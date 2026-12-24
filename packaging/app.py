"""Start of the packaged Windows app. With files given (dropped on the icon), it adds them."""

import sys

from halal_music_remover.cli import gui

sys.exit(gui())
