#!/usr/bin/env python3
"""Legge e tocca la schermata dell'emulatore passando da adb.

  schermo.py testi                      elenca i testi visibili
  schermo.py aspetta <regex> [secondi]  attende che compaia un testo
  schermo.py tocca <regex> [secondi]    attende un testo e lo tocca
  schermo.py scatta <file.png>          salva uno screenshot
"""
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET


def adb(*argomenti):
    return subprocess.run(["adb", *argomenti], capture_output=True, timeout=60).stdout


# In fondo allo schermo c'è la barra di Android: copre ciò che le sta sotto e ne riceve i tocchi.
PARTE_LIBERA = 0.94


def nodi():
    """Testi visibili con il centro del loro riquadro. Vuoto se la schermata sta cambiando."""
    grezzo = adb("exec-out", "uiautomator", "dump", "/dev/tty").decode("utf-8", "replace")
    fine = grezzo.rfind("</hierarchy>")
    if fine < 0:
        return []
    trovati = []
    altezza = 0
    for nodo in ET.fromstring(grezzo[grezzo.find("<?xml"): fine + len("</hierarchy>")]).iter("node"):
        x1, y1, x2, y2 = map(int, re.findall(r"-?\d+", nodo.get("bounds")))
        altezza = max(altezza, y2)
        testo = nodo.get("text") or nodo.get("content-desc")
        if testo:
            trovati.append((testo, (x1 + x2) // 2, (y1 + y2) // 2))
    return [(testo, x, y) for testo, x, y in trovati if y < altezza * PARTE_LIBERA]


def aspetta(regex, secondi):
    scadenza = time.monotonic() + secondi
    visti = []
    while time.monotonic() < scadenza:
        visti = nodi() or visti
        for testo, x, y in visti:
            if re.search(regex, testo):
                return testo, x, y
        time.sleep(1)
    sys.exit(f"ERRORE: '{regex}' non è comparso entro {secondi} s. Visibili: {[t for t, _, _ in visti]}")


def main():
    comando, *resto = sys.argv[1:] or [""]
    secondi = int(resto[1]) if len(resto) > 1 else 60
    if comando == "testi":
        print("\n".join(t for t, _, _ in nodi()))
    elif comando == "aspetta":
        print("visibile:", aspetta(resto[0], secondi)[0])
    elif comando == "tocca":
        testo, x, y = aspetta(resto[0], secondi)
        adb("shell", "input", "tap", str(x), str(y))
        print("toccato:", testo)
    elif comando == "scatta":
        with open(resto[0], "wb") as f:
            f.write(adb("exec-out", "screencap", "-p"))
    else:
        sys.exit(__doc__)


main()
