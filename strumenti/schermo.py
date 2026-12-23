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


def fine_libera():
    """In fondo c'è la barra di Android: copre ciò che le sta sotto e ne riceve i tocchi.

    Conta l'altezza dello schermo: pannelli e finestre di dialogo sono più bassi.
    """
    altezza = int(re.findall(rb"\d+x(\d+)", adb("shell", "wm", "size"))[-1])
    return altezza * 0.945


def nodi():
    """Testi visibili con il centro del loro riquadro. Vuoto se la schermata sta cambiando."""
    grezzo = adb("exec-out", "uiautomator", "dump", "/dev/tty").decode("utf-8", "replace")
    fine = grezzo.rfind("</hierarchy>")
    if fine < 0:
        return []
    trovati = []
    for nodo in ET.fromstring(grezzo[grezzo.find("<?xml"): fine + len("</hierarchy>")]).iter("node"):
        testo = nodo.get("text") or nodo.get("content-desc")
        if testo:
            x1, y1, x2, y2 = map(int, re.findall(r"-?\d+", nodo.get("bounds")))
            trovati.append((testo, (x1 + x2) // 2, (y1 + y2) // 2))
    limite = fine_libera()
    return [(testo, x, y) for testo, x, y in trovati if y < limite]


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
        # Se un tocco va a vuoto, qui si vede dove è finito.
        with open("prove/tocchi.txt", "a", encoding="utf-8") as f:
            f.write(f"{time.strftime('%H:%M:%S')} '{testo}' in {x},{y}; libero fino a {fine_libera():.0f}\n")
        print("toccato:", testo)
    elif comando == "scatta":
        with open(resto[0], "wb") as f:
            f.write(adb("exec-out", "screencap", "-p"))
    else:
        sys.exit(__doc__)


main()
