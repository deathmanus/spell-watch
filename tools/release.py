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

# These documentation sources are reviewed separately from installer URLs.
DOC_REPOS = {"foundryvtt/dnd5e", "tposney/dae", "tposney/midi-qol", "DFreds/dfreds-effects-panel",
             "DFreds/dfreds-effects-to-chat", "MangoFVTT/fvtt-ready-set-roll-5e",
             "TacticalOtaku/Build-n-Action", f"{OWNER}/spell-watch"}
# Match explicit schemes and host-like // links, but allow ordinary JS comments.
URL = re.compile(r"""(?:[a-z][a-z0-9+.-]*://|//(?=localhost\b|[\w-]+(?:\.\w|/|:\d)|\[))[^\s'"<>()\x60]+""",
                 re.IGNORECASE)


def check(ok, message):
    if not ok:
        raise ValueError(message)


def links(owner, layout):
    check(re.fullmatch(r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?", owner),
          "Provide the verified GitHub owner")
    check(layout in ("raw", "releases"), "Unknown layout")
    # A prerelease suffix is part of the identity, including in directory and archive names.
    identifier = r"[0-9A-Za-z][0-9A-Za-z-]*"
    check(re.fullmatch(rf"[0-9]+\.[0-9]+\.[0-9]+(?:-{identifier}(?:\.{identifier})*)?", VERSION),
          "Expected X.Y.Z with an optional prerelease suffix")
    url = f"https://github.com/{owner}/spell-watch"
    if layout == "releases":
        stable = url + "/releases/latest/download/module.json"
        archive = f"{url}/releases/download/v{VERSION}/{ARCHIVE}"
    else:
        base = f"https://raw.githubusercontent.com/{owner}/spell-watch/main"
        stable = base + "/module.json"
        archive = f"{base}/dist/v{VERSION}/{ARCHIVE}"
    return {"url": url, "manifest": stable, "download": archive}


def metadata(owner, layout):
    destination = links(owner, layout)
    data = json.loads((ROOT / "module.json").read_bytes())
    check(set(data) == {"id", "title", "description", "version", "authors", "compatibility",
                        "relationships", "esmodules", "styles", "languages", "url", "manifest", "download"},
          "Unexpected manifest fields")
    check((data["id"], data["version"], data["title"]) == ("spell-watch-cz", VERSION, "Spell Watch"),
          "Unexpected package identity")
    check(data["esmodules"] == ["watch.mjs"] and data["styles"] == ["watch.css"]
          and data["languages"] == [{"lang": "en", "name": "English", "path": "lang/en.json"}],
          "Unexpected entry point")
    check(data["compatibility"] == {"minimum": "14.371", "verified": "14.371", "maximum": "14.999"}
          and data["relationships"] == {
              "systems": [{"id": "dnd5e", "type": "system",
                           "compatibility": {"minimum": "6.1.2", "maximum": "6.1.999"}}],
              "recommends": [{"id": "midi-qol", "type": "module", "compatibility": {"minimum": "14.7.5"}}]
          }, "Review compatibility and dependencies before changing the supported range")
    check(not URL.search(json.dumps([data["authors"], data["description"]])), "Unexpected metadata URL")
    check(all(data[key] == value for key, value in links(OWNER, DEFAULT_LAYOUT).items()),
          "Root manifest URLs do not match this release")
    return {**data, **destination}


def manifest_bytes(owner, layout):
    content = (json.dumps(metadata(owner, layout), indent=2) + "\n").encode()
    if (owner, layout) == (OWNER, DEFAULT_LAYOUT):
        check(content == (ROOT / "module.json").read_bytes(), "Noncanonical root manifest")
    return content


def check_payload(files):
    for name, content in files.items():
        if name == "module.json":
            continue  # Already matched byte for byte against the checked manifest.
        for url in URL.findall(content.decode()):
            u = urlsplit(url)
            repo = "/".join(u.path.split("/")[1:3])
            allowed = (u.netloc in {"foundryvtt.com", "www.dfreds-modules.com"}
                       or (u.netloc in {"github.com", "raw.githubusercontent.com"} and repo in DOC_REPOS))
            check(name.endswith(".md") and u.scheme == "https" and allowed and not u.query,
                  f"Unreviewed URL in {name}")
    heading = f"# Spell Watch {VERSION}"
    readme = files["README.md"].decode()
    versions = re.findall(r"(?:--output dist/v|\| Spell Watch )([^\s/|`]+)",
                          readme + "\n" + files["PUBLISH.md"].decode())
    check(all(v == VERSION for v in versions) and readme.partition("\n")[0] == heading
          and files["TESTING.md"].decode().partition("\n")[0] == heading + " verification",
          "Guide version differs from the manifest")
    official = links(OWNER, DEFAULT_LAYOUT)
    installer = {url for url in URL.findall(readme) if f"/{OWNER}/spell-watch/" in url
                 and ("/dist/" in url or url.endswith("/module.json") or url.endswith(".zip"))}
    check(installer == {official["manifest"], official["download"],
                        f"{official['url']}/blob/main/dist/v{VERSION}/SHA256SUMS"},
          "README installer links differ from this release")


def inspect_archive(package, manifest):
    with ZipFile(io.BytesIO(package)) as archive:
        check(tuple(archive.namelist()) == INSTALL and archive.testzip() is None, "Invalid ZIP contents")
        files = {name: archive.read(name) for name in INSTALL}
    check(files["module.json"] == manifest, "Embedded manifest differs")
    check(all(data.strip() for data in files.values()), "Empty ZIP entry")
    check_payload(files)
    return files


def checksums(manifest, package):
    return "".join(hashlib.sha256(content).hexdigest() + "  " + name + "\n"
                   for name, content in [("module.json", manifest), (ARCHIVE, package)]).encode()


def verify_bundle(assets):
    manifest, package = assets["module.json"], assets[ARCHIVE]
    check(manifest == manifest_bytes(OWNER, DEFAULT_LAYOUT), "Distribution manifest differs from root")
    check(assets["SHA256SUMS"] == checksums(manifest, package), "Distribution SHA256SUMS differ")
    inspect_archive(package, manifest)


def tracked():
    directory = ROOT / "dist" / f"v{VERSION}"
    names = {"module.json", ARCHIVE, "SHA256SUMS"}
    check({p.name for p in directory.iterdir()} == names, "Unexpected distribution files")
    assets = {name: (directory / name).read_bytes() for name in names}
    verify_bundle(assets)
    return assets


def build(owner, layout):
    manifest = manifest_bytes(owner, layout)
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
    check(inspect_archive(package, manifest) == files, "ZIP differs from sources")
    assets = {"module.json": manifest, ARCHIVE: package, "SHA256SUMS": checksums(manifest, package)}
    if (ROOT / "dist" / f"v{VERSION}").exists():
        check(assets == tracked(),
              f"Version {VERSION} already published with different files. Bump the version.")
    return assets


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
    inspect_archive(package, live)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--owner", default=OWNER)
    parser.add_argument("--layout", choices=["releases", "raw"], default=DEFAULT_LAYOUT)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--verify-live", action="store_true")
    args = parser.parse_args()
    check(args.output.resolve() != ROOT, "Use a separate output directory")
    official = (args.owner, args.layout) == (OWNER, DEFAULT_LAYOUT)
    assets = tracked() if args.verify_live and official else build(args.owner, args.layout)
    if args.verify_live:
        for name, content in assets.items():
            check((args.output / name).read_bytes() == content, f"Local asset differs: {name}")
        verify_public(assets)
        print("Verified both anonymous downloads and the embedded manifest.")
    else:
        if args.output.exists():
            check(all(p.name in assets and p.is_file() and p.read_bytes() == assets[p.name]
                      for p in args.output.iterdir()), "Use a fresh output directory")
        else:
            args.output.mkdir(parents=True)
        for name, content in assets.items():
            path = args.output / name
            if not path.exists():
                path.write_bytes(content)
        print("Local build only")
    print(assets["SHA256SUMS"].decode(), end="")


if __name__ == "__main__":
    main()
