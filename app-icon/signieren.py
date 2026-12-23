# Macht aus dem festen App-Schlüssel (GitHub-Secret APP_KEY) die Dateien zum Signieren.
# Aufruf: python signieren.py <Zielordner> <Zertifikat im Repo>
import os, re, sys, base64, datetime, pathlib
from cryptography import x509
from cryptography.x509.oid import NameOID
from cryptography.hazmat.primitives import hashes, serialization as S
from cryptography.hazmat.primitives.asymmetric import rsa

ziel, repo = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
roh = os.environ.get('APP_KEY', '').strip()
fest = bool(roh)
if fest:
    m = re.search(r'BEGIN PRIVATE KEY-+(.*?)-+END PRIVATE KEY', roh.replace('\\n', ' '), re.S)
    if not m:
        sys.exit('::error::APP_KEY: Der Text ist nicht vollständig. Bitte auf der Hilfsseite neu kopieren.')
    try:
        key = S.load_der_private_key(base64.b64decode(re.sub(r'\s', '', m[1]), validate=True), None)
    except Exception:
        sys.exit('::error::APP_KEY: Der Schlüssel ist beschädigt. Bitte auf der Hilfsseite neu kopieren.')
else:
    key = rsa.generate_private_key(65537, 2048)
    print('::warning::APP_KEY fehlt. Probelauf mit Wegwerf-Schlüssel, es wird nichts veröffentlicht.')

pub = lambda k: k.public_bytes(S.Encoding.DER, S.PublicFormat.SubjectPublicKeyInfo)
if fest and repo.exists():
    cert = x509.load_pem_x509_certificate(repo.read_bytes())
    if pub(cert.public_key()) != pub(key.public_key()):
        sys.exit('::error::APP_KEY ist nicht der Schlüssel, mit dem die App bisher gebaut wurde.')
else:
    n = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, 'Bolzplatzboerse')])
    cert = (x509.CertificateBuilder().subject_name(n).issuer_name(n).public_key(key.public_key())
            .serial_number(1).not_valid_before(datetime.datetime(2026, 1, 1))
            .not_valid_after(datetime.datetime(2076, 1, 1)).sign(key, hashes.SHA256()))
ziel.mkdir(parents=True, exist_ok=True)
(ziel / 'k.pk8').write_bytes(key.private_bytes(S.Encoding.DER, S.PrivateFormat.PKCS8, S.NoEncryption()))
(ziel / 'app-zertifikat.pem').write_bytes(cert.public_bytes(S.Encoding.PEM))
if os.environ.get('GITHUB_OUTPUT'):
    open(os.environ['GITHUB_OUTPUT'], 'a').write(f"fest={'ja' if fest else 'nein'}\n")
print('Fingerabdruck', cert.fingerprint(hashes.SHA256()).hex())
