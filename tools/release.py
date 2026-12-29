"""Build and optionally check Spell Watch distribution assets. Never creates or edits a remote."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import re
from urllib.parse import urlsplit
from urllib.request import urlopen
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parent.parent
OWNER = "deathmanus"
DEFAULT_LAYOUT = "raw"
VERSION = "0.2.0"
ARCHIVE = f"spell-watch-{VERSION}.zip"
INSTALL = ("module.json", "watch.mjs", "state.mjs", "watch.css", "lang/en.json",
           "README.md", "DESIGN.md", "TESTING.md", "PUBLISH.md")


def check(ok, message):
    if not ok:
        raise ValueError(message)


def metadata(owner, layout):
    check(re.fullmatch(r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?", owner),
          "Provide the verified GitHub owner")
    data = json.loads((ROOT / "module.json").read_bytes())
    check((data["id"], data["version"], data["title"]) == ("spell-watch-cz", VERSION, "Spell Watch"),
          "Unexpected package identity")
    check(data["esmodules"] == ["watch.mjs"] and data["styles"] == ["watch.css"]
          and data["languages"] == [{"lang": "en", "name": "English", "path": "lang/en.json"}],
          "Unexpected entry point")
    url = f"https://github.com/{owner}/spell-watch"
    if layout == "releases":
        stable = url + "/releases/latest/download/module.json"
        archive = f"{url}/releases/download/v{VERSION}/{ARCHIVE}"
    else:
        base = f"https://raw.githubusercontent.com/{owner}/spell-watch/main"
        stable = base + "/module.json"
        archive = f"{base}/dist/v{VERSION}/{ARCHIVE}"
    data.update(url=url, manifest=stable, download=archive)
    return data


def build(owner, layout):
    data = metadata(owner, layout)
    manifest = (json.dumps(data, indent=2) + "\n").encode()
    files = {name: (ROOT / name).read_bytes() for name in INSTALL}
    files["module.json"] = manifest
    buf = io.BytesIO()
    with ZipFile(buf, "w") as archive:
        for name, content in files.items():
            info = ZipInfo(name, (2026, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, content, compress_type=ZIP_DEFLATED, compresslevel=9)
    package = buf.getvalue()
    with ZipFile(io.BytesIO(package)) as archive:
        check(archive.testzip() is None and tuple(archive.namelist()) == INSTALL, "Invalid ZIP")
        for name, content in files.items():
            check(archive.read(name) == content, f"Incorrect entry {name}")
    sums = "".join(hashlib.sha256(content).hexdigest() + "  " + name + "\n"
                   for name, content in [("module.json", manifest), (ARCHIVE, package)])
    return {"module.json": manifest, ARCHIVE: package, "SHA256SUMS": sums.encode()}


def fetch(url):
    # No account, cookies, GitHub API key or authorization headers.
    with urlopen(url, timeout=30) as response:
        check(response.status == 200 and urlsplit(response.geturl()).scheme == "https", "Expected HTTPS 200")
        body = response.read(2_000_001)
        check(0 < len(body) <= 2_000_000, "Unexpected download size")
        return body


def verify_public(assets, download=fetch):
    expected = json.loads(assets["module.json"])
    live = download(expected["manifest"])
    check(json.loads(live) == expected and live == assets["module.json"], "Live manifest differs")
    package = download(expected["download"])
    check(hashlib.sha256(package).digest() == hashlib.sha256(assets[ARCHIVE]).digest(), "ZIP SHA-256 differs")
    with ZipFile(io.BytesIO(package)) as z:
        check(tuple(z.namelist()) == INSTALL and z.read("module.json") == live and z.testzip() is None,
              "Live archive layout or manifest differs")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--owner", default=OWNER)
    parser.add_argument("--layout", choices=["releases", "raw"], default=DEFAULT_LAYOUT)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--verify-live", action="store_true")
    args = parser.parse_args()
    check(args.output.resolve() != ROOT, "Use a separate output directory")
    assets = build(args.owner, args.layout)
    if args.owner == OWNER and args.layout == DEFAULT_LAYOUT:
        check(assets["module.json"] == (ROOT / "module.json").read_bytes(), "Update the root manifest URLs")
    if args.verify_live:
        for name, content in assets.items():
            check((args.output / name).read_bytes() == content, f"Local asset differs: {name}")
        verify_public(assets)
        print("Verified both anonymous downloads and the embedded manifest.")
    else:
        args.output.mkdir(parents=True, exist_ok=True)
        for name, content in assets.items():
            path = args.output / name
            check(not path.exists() or path.read_bytes() == content, "Use a fresh output directory")
            if not path.exists():
                path.write_bytes(content)
        print("Local build only")
    print(assets["SHA256SUMS"].decode(), end="")


if __name__ == "__main__":
    main()
