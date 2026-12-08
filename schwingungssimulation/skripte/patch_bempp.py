"""bempp-cl opencl_assemblers.py: Ergebnispuffer ohne enqueue_fill_buffer auf 0 setzen.
Auf der RTX 3090 (Windows, Treiber 617.14) scheitert enqueue_fill_buffer bei Puffern/Offsets ab 2 GiB mit OUT_OF_RESOURCES;
Kernel-Zugriffe und enqueue_copy hinter 2 GiB funktionieren (skripte/cl_limit_test.py). Sicherung: .orig"""
import os, shutil
p = r"D:\Programme\dev\horn-tower\bem-env\Lib\site-packages\bempp_cl\core\opencl_assemblers.py"
if not os.path.exists(p + ".orig"):
    shutil.copy(p, p + ".orig")
s = open(p, encoding="utf-8", newline="").read()
nl = "\r\n" if "\r\n" in s else "\n"
s = s.replace("\r\n", "\n")
old = "        _cl.enqueue_fill_buffer(queue, result_buffer, _np.uint8(0), 0, result.nbytes)\n"
new = '''        _zeros = _np.zeros(2 ** 26, dtype=_np.uint8)   # 64 MiB; Nullsetzen per Kopie statt enqueue_fill_buffer (Treiberfehler ab 2 GiB)
        for _o in range(0, result.nbytes, _zeros.nbytes):
            _n = min(_zeros.nbytes, result.nbytes - _o)
            _cl.enqueue_copy(queue, result_buffer, _zeros[:_n], dst_offset=_o)
        queue.finish()
'''
assert old in s, "Zeile nicht gefunden"
s = s.replace(old, new, 1)
open(p, "w", encoding="utf-8", newline="").write(s.replace("\n", nl))
print("gepatcht")
