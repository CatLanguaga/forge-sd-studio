"""Route saved outputs to a separate NSFW folder based on the positive prompt.

An output whose positive prompt matches a term of ``nsfw_terms.txt`` is saved in
``<parent>/NSFW/<folder>`` instead of ``<parent>/<folder>``, e.g.
``output/txt2img-images`` -> ``output/NSFW/txt2img-images``.

The negative prompt is never inspected: it usually contains words such as "nsfw"
or "nipples" precisely to avoid them.

This module has no dependency on the rest of the webui so that it can also be
used by ``scripts_tools/nsfw_sort_existing.py``.
"""

import os
import re

NSFW_DIRNAME = "NSFW"
_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TERMS_FILE = os.path.join(_ROOT, "nsfw_terms.txt")
# Suggestive-but-not-NSFW terms ("Sketchy"). They never change where a file is saved:
# SD Studio only uses them to blur those images in its gallery (see rating()).
SKETCHY_FILE = os.path.join(_ROOT, "sketchy_terms.txt")

_cache = {}  # terms file path -> {"mtime", "safe", "terms"}


def _compile(phrases: list[str]):
    """Build one word-bounded regex matching any of `phrases`, or None if the list is empty."""
    if not phrases:
        return None

    # longest first, so "covered erect nipples" wins over shorter overlapping phrases
    body = "|".join(re.escape(p) for p in sorted(set(phrases), key=len, reverse=True))
    return re.compile(rf"(?<!\w)(?:{body})(?!\w)")


def _normalize(text: str) -> str:
    """Lowercase a prompt and strip its syntax (extra networks, weights, brackets, underscores)."""
    text = text.lower()
    text = re.sub(r"<[^<>]*>", " , ", text)  # <lora:name:1> : file names must not count
    text = re.sub(r":\s*-?\d*\.?\d+", " ", text)  # (tag:1.2)
    text = text.replace("\\", "")
    text = re.sub(r"[|\n\r]", " , ", text)
    text = re.sub(r"[(){}\[\]]", " ", text)
    text = re.sub(r"[_\-]", " ", text)
    return re.sub(r"[ \t]+", " ", text)


def _terms(path: str = TERMS_FILE):
    """
    Load (and cache until the file changes) the two regexes of a terms file.

    Parameters:
        path: terms file (nsfw_terms.txt or sketchy_terms.txt), one phrase per line,
              "#" comments, "!" marks a safe phrase.

    Returns: (safe, terms) - `safe` phrases are removed from the prompt before `terms` is
    searched. (None, None) when the file does not exist.
    """
    try:
        mtime = os.path.getmtime(path)
    except OSError:
        if path not in _cache:  # warn once per file, not on every image
            print(f"[nsfw] {path} not found; its terms are ignored")
            _cache[path] = {"mtime": None, "safe": None, "terms": None}
        return None, None

    entry = _cache.get(path)
    if entry is None or entry["mtime"] != mtime:
        safe, terms = [], []
        with open(path, "r", encoding="utf-8-sig") as file:
            for line in file:
                line = line.split("#", 1)[0].strip()
                if not line:
                    continue
                target = safe if line.startswith("!") else terms
                phrase = _normalize(line.lstrip("!")).strip()
                if phrase:
                    target.append(phrase)
        entry = _cache[path] = {"mtime": mtime, "safe": _compile(safe), "terms": _compile(terms)}

    return entry["safe"], entry["terms"]


def _matches(text: str, path: str) -> bool:
    """True if the positive prompt `text` contains a term of the terms file `path`."""
    if not text:
        return False

    safe, terms = _terms(path)
    if terms is None:
        return False

    text = _normalize(text)
    if safe is not None:
        text = safe.sub(" , ", text)

    return terms.search(text) is not None


def is_nsfw(text: str) -> bool:
    """True if the positive prompt `text` contains an NSFW term (nsfw_terms.txt)."""
    return _matches(text, TERMS_FILE)


def is_sketchy(text: str) -> bool:
    """
    True if the positive prompt `text` contains a suggestive term (sketchy_terms.txt).

    The NSFW safe phrases are NOT removed here, so "covered nipples" can be listed as sketchy
    while it never makes an image NSFW. Does not check NSFW terms: use rating() for that.
    """
    return _matches(text, SKETCHY_FILE)


def rating(text: str) -> str:
    """
    Classify a positive prompt for SD Studio's gallery.

    Returns: "nsfw" (an nsfw_terms.txt term; it wins), "sketchy" (a sketchy_terms.txt term)
    or "sfw".
    """
    if is_nsfw(text):
        return "nsfw"
    if is_sketchy(text):
        return "sketchy"
    return "sfw"


def positive_from_infotext(infotext: str) -> str:
    """
    Extract only the positive prompts from a generation infotext.

    Returns the main positive prompt followed by the Hires. fix / ADetailer positive
    prompts found in the parameters line. Negative prompts are left out.
    """
    if not infotext or not isinstance(infotext, str):
        return ""

    head, separator, params = infotext.partition("\nNegative prompt:")
    if not separator:
        head, separator, params = infotext.rpartition("\nSteps:")
        if not separator:
            head, params = infotext, ""

    extra = re.findall(r'(?:Hires|ADetailer) prompt[^:,]*: ("(?:\\.|[^"\\])*"|[^,\n]*)', params)
    return " , ".join([head, *(e.replace("\\n", " , ") for e in extra)])


def nsfw_dir(path: str) -> str:
    """NSFW counterpart of an output folder: `<parent>/NSFW/<folder>`."""
    path = os.path.normpath(path)
    parent, name = os.path.split(path)

    if NSFW_DIRNAME in (name, os.path.basename(parent)):
        return path

    return os.path.join(parent, NSFW_DIRNAME, name)


def route(path: str, prompt=None, infotexts=(), p=None, grid: bool = False) -> str:
    """
    Choose the folder an output has to be saved in.

    Parameters:
        path: the regular output folder (before date subfolders are appended).
        prompt: positive prompt of this output, if the caller knows it.
        infotexts: generation infotexts attached to this output (None entries are ignored).
        p: processing object; used for grids (every prompt counts) and as a last
           resort when neither `prompt` nor `infotexts` are given (e.g. init images).
        grid: whether the output is a grid.

    Returns: `path`, or its NSFW counterpart.
    """
    texts = [prompt if isinstance(prompt, str) else ""]
    texts += [positive_from_infotext(i) for i in infotexts]

    if grid:
        texts += [t for t in (getattr(p, "all_prompts", None) or []) if isinstance(t, str)]

    if not any(texts):
        fallback = getattr(p, "prompt", None)
        texts += fallback if isinstance(fallback, list) else [fallback]

    if any(is_nsfw(t) for t in texts if isinstance(t, str)):
        return nsfw_dir(path)

    return path
