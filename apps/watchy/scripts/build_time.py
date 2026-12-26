"""Gives the firmware the moment it was built, for setting the watch's clock.

Defined for src/ alone, so that a new build doesn't recompile the libraries.
"""

import time

Import("projenv")  # noqa: F821 (PlatformIO provides it)

projenv.Append(CPPDEFINES=[("BUILD_EPOCH", int(time.time()))])  # noqa: F821
