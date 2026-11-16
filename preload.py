"""
sd-studio preload: runs while the WebUI builds its command-line parser, before any script loads.

Compatibility shim for Forge Neo + ADetailer:
    Neo removed the A1111 flag `--use-cpu`, but ADetailer (Bing-su/adetailer) reads
    `shared.cmd_opts.use_cpu` in its script __init__. Without the attribute ADetailer fails
    to initialize ("'Namespace' object has no attribute 'use_cpu'") and Studio loses
    "arreglar caras y manos".

    Re-registering the flag (same shape as A1111: list of module names, default empty)
    restores the attribute. On reForge/A1111 the flag already exists, so nothing is added.
"""


def preload(parser):
    """
    Add `--use-cpu` to the WebUI argument parser if the backend does not define it.

    @param parser: argparse.ArgumentParser of the WebUI (modules/cmd_args.py).
    @return: None. Mutates `parser` in place.
    """
    if any("--use-cpu" in action.option_strings for action in parser._actions):
        return  # reForge / A1111: flag already defined, adding it again would raise
    parser.add_argument(
        "--use-cpu", nargs="+", default=[], type=str.lower,
        help="(added by sd-studio for ADetailer on Forge Neo) modules to run on CPU, e.g. adetailer",
    )
