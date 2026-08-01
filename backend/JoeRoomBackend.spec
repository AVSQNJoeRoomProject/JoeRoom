# -*- mode: python ; coding: utf-8 -*-

from PyInstaller.utils.hooks import collect_all


# RapidOCR keeps its ONNX models as package data. PyInstaller follows the
# Python imports but does not automatically copy those model files into the
# bundled backend, so collect the complete OCR and ONNX runtime packages.
rapidocr_datas, rapidocr_binaries, rapidocr_hiddenimports = collect_all("rapidocr_onnxruntime")
onnx_datas, onnx_binaries, onnx_hiddenimports = collect_all("onnxruntime")


a = Analysis(
    ['run_server.py'],
    pathex=[],
    binaries=rapidocr_binaries + onnx_binaries,
    datas=rapidocr_datas + onnx_datas,
    hiddenimports=rapidocr_hiddenimports + onnx_hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name='JoeRoomBackend',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=True,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)
