"""Check tracked assets and in-memory release candidates without network access."""
from contextlib import contextmanager, redirect_stdout
import hashlib
import io
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import release


@contextmanager
def edit_sources(changes):
    """Override a few source bytes without touching the checkout or dist."""
    read = Path.read_bytes
    paths = {release.ROOT / name: content for name, content in changes.items()}
    with patch.object(Path, "read_bytes", lambda p: paths[p] if p in paths else read(p)):
        yield


@contextmanager
def candidate_version(version):
    """Model an unpublished build without changing the checkout or the tracked release."""
    changes = {name: (release.ROOT / name).read_bytes().replace(release.VERSION.encode(), version.encode())
               for name in ("module.json", "README.md", "TESTING.md", "PUBLISH.md")}
    with (edit_sources(changes), patch.object(release, "VERSION", version),
          patch.object(release, "ARCHIVE", f"spell-watch-{version}.zip")):
        yield


def repack(assets, changes):
    """Recompute both checksums so a malformed ZIP reaches the content checks."""
    buf = io.BytesIO()
    with ZipFile(io.BytesIO(assets[release.ARCHIVE])) as original, ZipFile(buf, "w") as archive:
        entries = {name: original.read(name) for name in original.namelist()}
        entries.update(changes)
        for name, content in entries.items():
            archive.writestr(name, content)
    result = {**assets, release.ARCHIVE: buf.getvalue()}
    result["SHA256SUMS"] = "".join(
        f"{hashlib.sha256(result[name]).hexdigest()}  {name}\n"
        for name in ("module.json", release.ARCHIVE)
    ).encode()
    return result


class ReleaseTest(unittest.TestCase):
    def test_published_layout(self):
        assets = release.tracked()
        self.assertEqual(assets["module.json"], (release.ROOT / "module.json").read_bytes())
        meta = json.loads(assets["module.json"])
        self.assertEqual(meta["id"], "spell-watch-cz")
        self.assertEqual(meta["version"], release.VERSION)
        base = "https://raw.githubusercontent.com/deathmanus/spell-watch/main/"
        self.assertEqual(meta["manifest"], base + "module.json")
        self.assertEqual(meta["download"], base + f"dist/v{release.VERSION}/spell-watch-{release.VERSION}.zip")
        with ZipFile(io.BytesIO(assets[release.ARCHIVE])) as archive:
            self.assertEqual(archive.namelist(), [
                "module.json", "watch.mjs", "state.mjs", "watch.css", "lang/en.json",
                "README.md", "DESIGN.md", "TESTING.md", "PUBLISH.md"
            ])
            self.assertEqual(archive.read("module.json"), assets["module.json"])
        with self.assertRaisesRegex(ValueError, "verified GitHub owner"):
            release.build("invalid/owner", "raw")

    def test_original_zip_keeps_published_digest(self):
        path = release.ROOT / "dist/v0.2.0/spell-watch-0.2.0.zip"
        self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(),
                         "195bcb8cfbd75190e44951844cf67c9a8806f3f55dbe3573d8abc66fc3671791")

    def test_verify_live_uses_tracked_bytes_even_after_source_changes(self):
        directory = release.ROOT / "dist" / f"v{release.VERSION}"
        with (edit_sources({"watch.mjs": b"// newer source\n"}),
              patch.object(sys, "argv", ["release.py", "--output", str(directory), "--verify-live"]),
              patch.object(release, "verify_public") as verify, redirect_stdout(io.StringIO())):
            release.main()
            verify.assert_called_once_with(release.tracked())

    def test_changed_sources_cannot_reuse_a_published_version(self):
        with edit_sources({"watch.mjs": b"// newer source\n"}):
            with self.assertRaisesRegex(ValueError, "already published"):
                release.build(release.OWNER, release.DEFAULT_LAYOUT)

    def test_reject_mixed_assets(self):
        assets = release.tracked()
        for name in ("module.json", "SHA256SUMS", release.ARCHIVE):
            with self.subTest(name=name), self.assertRaises(ValueError):
                release.verify_bundle({**assets, name: assets[name] + b" "})

    def test_reject_bad_payload_even_with_matching_checksums(self):
        assets = release.tracked()
        with ZipFile(io.BytesIO(assets[release.ARCHIVE])) as archive:
            readme = archive.read("README.md")
        for changes, reason in (
            ({"module.json": b'{"version":"0.0.0"}'}, "Embedded manifest"),
            ({"tests/fixture.js": b"fixture"}, "ZIP"),
            ({"watch.css": b""}, "Empty ZIP"),
            ({"PUBLISH.md": b"--output dist/v0.0.1 --verify-live"}, "version"),
            ({"watch.mjs": b'const host = "http://localhost:30000" '}, "URL"),
            ({"DESIGN.md": b"[preview](https://private.invalid/preview)"}, "URL"),
            ({"DESIGN.md": b"[preview](//localhost:30000/)"}, "URL"),
            ({"README.md": readme.replace(b"/SHA256SUMS", b"/previous/SHA256SUMS")}, "installer links"),
            ({"README.md": readme + b"\nhttps://github.com/example/unreviewed"}, "URL"),
            ({"README.md": readme + b"\nhttps://foundryvtt.com/?test=1"}, "URL"),
            ({"TESTING.md": b"# Spell Watch 0.0.0 verification\n"}, "version"),
        ):
            with self.subTest(reason=reason), self.assertRaisesRegex(ValueError, reason):
                release.verify_bundle(repack(assets, changes))

    def test_comments_and_historical_notes_are_allowed(self):
        assets = release.tracked()
        with ZipFile(io.BytesIO(assets[release.ARCHIVE])) as archive:
            entries = {name: archive.read(name) for name in archive.namelist()}
        entries["watch.mjs"] += b"\n//TODO\n"
        entries["TESTING.md"] += b"\nEarlier release 0.0.1\n"
        release.check_payload(entries)

    def test_reject_bad_source_manifest_before_rewriting_links(self):
        for key, value in (
            ("version", "0.0.0"), ("download", "https://private.invalid/old.zip"),
            ("manifest", "http://localhost/module.json"), ("scripts", ["tests/fixture.js"]),
            ("compatibility", {"minimum": "13"}), ("system", "6.0.6"), ("requires", [{"id": "midi-qol", "type": "module"}]),
        ):
            data = json.loads((release.ROOT / "module.json").read_bytes())
            if key == "system":
                data["relationships"]["systems"][0]["compatibility"]["minimum"] = value
            elif key == "requires":
                data["relationships"]["requires"] = value
            else:
                data[key] = value
            content = (json.dumps(data, indent=2) + "\n").encode()
            with (self.subTest(key=key), edit_sources({"module.json": content}),
                  self.assertRaises(ValueError)):
                release.metadata(release.OWNER, release.DEFAULT_LAYOUT)

    def test_refuse_mixed_output_before_writing(self):
        assets = release.tracked()
        # This existing directory contains version directories, not the three release files.
        args = ["release.py", "--output", str(release.ROOT / "dist")]
        with (patch.object(sys, "argv", args), patch.object(release, "build", return_value=assets),
              patch.object(Path, "write_bytes") as write, self.assertRaisesRegex(ValueError, "fresh output")):
            release.main()
        write.assert_not_called()

    def test_prerelease_preserves_the_full_version(self):
        version = "9.8.7-rc.1"
        with candidate_version(version):
            assets = release.build(release.OWNER, release.DEFAULT_LAYOUT)
            release.verify_bundle(assets)
            meta = json.loads(assets["module.json"])
            self.assertEqual(meta["version"], version)
            self.assertTrue(meta["download"].endswith("/dist/v9.8.7-rc.1/spell-watch-9.8.7-rc.1.zip"))
            with ZipFile(io.BytesIO(assets[release.ARCHIVE])) as archive:
                self.assertEqual(archive.read("module.json"), assets["module.json"])
                guide = archive.read("PUBLISH.md")
            for other in (b"9.8.7", b"9.8.7-rc.2"):
                with self.subTest(other=other):
                    wrong = assets["module.json"].replace(version.encode(), other)
                    with self.assertRaisesRegex(ValueError, "Embedded manifest"):
                        release.verify_bundle(repack(assets, {"module.json": wrong}))
                    wrong_guide = guide.replace(version.encode(), other)
                    with self.assertRaisesRegex(ValueError, "Guide version"):
                        release.verify_bundle(repack(assets, {"PUBLISH.md": wrong_guide}))

    def test_reject_incomplete_or_unsafe_suffix(self):
        for version in ("9.8.7-", "9.8.7-rc..1", "9.8.7-rc/1", "9.8.7-rc.1?draft"):
            with (self.subTest(version=version), candidate_version(version),
                  self.assertRaisesRegex(ValueError, "prerelease suffix")):
                release.build(release.OWNER, release.DEFAULT_LAYOUT)

    def test_release_links(self):
        with candidate_version("9.8.7"):
            self.check_links()

    def check_links(self):
        for owner, layout, base, suffix in (
            (release.OWNER, "raw", "https://raw.githubusercontent.com/deathmanus/spell-watch/main/",
             ("module.json", "dist/v9.8.7/spell-watch-9.8.7.zip")),
            ("example", "releases", "https://github.com/example/spell-watch/releases/",
             ("latest/download/module.json", "download/v9.8.7/spell-watch-9.8.7.zip")),
            ("example", "raw", "https://raw.githubusercontent.com/example/spell-watch/main/",
             ("module.json", "dist/v9.8.7/spell-watch-9.8.7.zip"))
        ):
            with self.subTest(owner=owner, layout=layout):
                assets = release.build(owner, layout)
                self.assertEqual(assets, release.build(owner, layout))
                meta = json.loads(assets["module.json"])
                self.assertEqual(meta["manifest"], base + suffix[0])
                self.assertEqual(meta["download"], base + suffix[1])
                responses = {meta["manifest"]: assets["module.json"], meta["download"]: assets[release.ARCHIVE]}
                release.verify_public(assets, responses.__getitem__)
                with ZipFile(io.BytesIO(assets[release.ARCHIVE])) as z:
                    self.assertEqual(z.read("module.json"), assets["module.json"])
                    for name in ("watch.mjs", "state.mjs", "watch.css", "lang/en.json"):
                        self.assertEqual(z.read(name), (release.ROOT / name).read_bytes())
                responses[meta["download"]] += b"changed"
                with self.assertRaisesRegex(ValueError, "SHA-256"):
                    release.verify_public(assets, responses.__getitem__)
                responses[meta["manifest"]] = b"{}"
                with self.assertRaisesRegex(ValueError, "manifest differs"):
                    release.verify_public(assets, responses.__getitem__)


if __name__ == "__main__":
    unittest.main()
