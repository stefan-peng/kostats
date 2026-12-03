"""File identity for bounded caches of device metadata, never document payloads."""
import os
from pathlib import Path


if os.name == "nt":
    import ctypes
    from ctypes import wintypes
    from msvcrt import get_osfhandle

    class FileBasicInfo(ctypes.Structure):
        _fields_ = [
            ("creation_time", ctypes.c_longlong),
            ("last_access_time", ctypes.c_longlong),
            ("last_write_time", ctypes.c_longlong),
            ("change_time", ctypes.c_longlong),
            ("file_attributes", wintypes.DWORD),
        ]

    FILE_BASIC_INFO_CLASS = 0
    get_file_information = ctypes.WinDLL("kernel32", use_last_error=True).GetFileInformationByHandleEx
    get_file_information.argtypes = (wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD)
    get_file_information.restype = wintypes.BOOL


def file_fingerprint(path: Path) -> tuple[int, int, int, int, int]:
    if os.name == "nt":
        # Windows st_ctime is creation time. Query the change time and file
        # identity on the same handle so path replacement cannot mix metadata.
        fd = os.open(path, os.O_RDONLY | os.O_BINARY)
        try:
            stat = os.fstat(fd)
            info = FileBasicInfo()
            if not get_file_information(
                get_osfhandle(fd), FILE_BASIC_INFO_CLASS, ctypes.byref(info), ctypes.sizeof(info)
            ):
                raise ctypes.WinError(ctypes.get_last_error())
        finally:
            os.close(fd)
        change_time = info.change_time
    else:
        stat = path.stat()
        change_time = stat.st_ctime_ns
    return stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns, change_time
