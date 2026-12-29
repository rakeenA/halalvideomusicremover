"""Ask Windows not to slow given processes of ours down while nobody is at the PC (its "efficiency mode").

Affects only the processes named, and only while they run. No system setting is changed.
"""
import ctypes, sys
from ctypes import wintypes as w
k = ctypes.WinDLL("kernel32", use_last_error=True); k.OpenProcess.restype = w.HANDLE; k.OpenProcess.argtypes = [w.DWORD, w.BOOL, w.DWORD]
k.SetProcessInformation.argtypes = [w.HANDLE, ctypes.c_int, ctypes.c_void_p, w.DWORD]; k.GetCurrentProcess.restype = w.HANDLE; k.GetPriorityClass.argtypes = [w.HANDLE]
class State(ctypes.Structure): _fields_ = [("Version", w.ULONG), ("ControlMask", w.ULONG), ("StateMask", w.ULONG)]
# CORES=2 or 4: also keep to that many of this PC's small cores, as a stand-in for a weak laptop.
k.SetProcessAffinityMask.argtypes = [w.HANDLE, ctypes.c_size_t]
import os
small = {"": 0, "2": 0b11 << 8, "4": 0b1111 << 8}[os.environ.get("CORES", "")]
def full(pid=None):
    h = k.OpenProcess(0x0200 | 0x1000, False, pid) if pid else k.GetCurrentProcess()
    if small and not k.SetProcessAffinityMask(h, small): print("could not limit", pid)
    s = State(1, 1 | 4, 0); return bool(k.SetProcessInformation(h, 4, ctypes.byref(s), ctypes.sizeof(s))), hex(k.GetPriorityClass(h))
if __name__ == "__main__": print(*(full(int(p)) for p in sys.argv[1:]))
