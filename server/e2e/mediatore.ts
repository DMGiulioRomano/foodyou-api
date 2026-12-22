// Sta tra il telefono e il server, per far cadere la rete e uccidere l'app nei punti scelti.
// Gira in un thread suo: la prova si ferma mentre aspetta adb, questo no.
import { execFileSync } from "node:child_process";
import { createServer, request } from "node:http";
import { parentPort, workerData } from "node:worker_threads";

export const GUASTI = ["niente", "spenta", "uccidi prima della conferma", "uccidi dopo la conferma", "uccidi mentre applica"] as const;

if (parentPort) {
  const { comandi, da, a, pacchetto } = workerData as { comandi: Int32Array; da: number; a: number; pacchetto: string };
  const guasto = () => GUASTI[Atomics.load(comandi, 0)]!;
  const adb = (comando: string) => {
    try {
      return execFileSync("adb", ["shell", comando], { encoding: "utf8", timeout: 20_000 }).trim();
    } catch {
      return "";
    }
  };
  /** Uccide l'app come farebbe il sistema, poi stacca la rete: Android può riaprirla subito. */
  const uccidi = (pid = adb(`pidof ${pacchetto}`)) => {
    if (pid) adb(`kill -9 ${pid}`);
    Atomics.store(comandi, 0, GUASTI.indexOf("spenta"));
  };
  createServer((domanda, risposta) => {
    const pezzi: Buffer[] = [];
    domanda.on("data", (p: Buffer) => pezzi.push(p));
    domanda.on("end", () => {
      Atomics.add(comandi, 2, 1);
      const percorso = domanda.url!.split("?")[0]!;
      if (guasto() === "spenta") return void domanda.socket.destroy();
      if (guasto() === "uccidi prima della conferma" && percorso === "/app/conferma") {
        uccidi();
        return void domanda.socket.destroy();
      }
      const inoltro = request({ port: a, host: "127.0.0.1", method: domanda.method, path: domanda.url, headers: { ...domanda.headers, "accept-encoding": "identity" } }, (r) => {
        const corpo: Buffer[] = [];
        r.on("data", (p: Buffer) => corpo.push(p));
        r.on("end", () => {
          const testo = Buffer.concat(corpo);
          if (guasto() === "uccidi dopo la conferma" && percorso === "/app/conferma") {
            uccidi();
            return void domanda.socket.destroy();
          }
          const applica = guasto() === "uccidi mentre applica" && percorso === "/app/comandi" && testo.includes('"strumento"');
          const pid = applica ? adb(`pidof ${pacchetto}`) : "";
          risposta.writeHead(r.statusCode!, { ...r.headers, "content-length": testo.length }).end(testo);
          if (applica) setTimeout(() => uccidi(pid), Atomics.load(comandi, 1));
        });
      });
      inoltro.on("error", () => domanda.socket.destroy());
      inoltro.end(Buffer.concat(pezzi));
    });
  }).listen(da, "127.0.0.1", () => parentPort!.postMessage("pronto"));
}
