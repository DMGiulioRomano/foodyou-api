// Disegna il codice QR nel browser: il testo non passa da nessun altro servizio.
const riquadro = document.getElementById("qr");
const codice = qrcode(0, "M");
codice.addData(riquadro.dataset.testo);
codice.make();
const immagine = document.createElement("img");
immagine.src = codice.createDataURL(6, 24);
immagine.alt = "Codice QR per collegare il telefono";
riquadro.replaceChildren(immagine);
document.getElementById("testo").addEventListener("focus", (e) => e.target.select());
