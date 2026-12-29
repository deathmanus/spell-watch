"""Use synthetic responses to exercise the release check without making network requests."""
import io
import json
from pathlib import Path
import sys
import unittest
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import release


class ReleaseTest(unittest.TestCase):
    def test_published_layout(self):
        assets = release.build(release.OWNER, release.DEFAULT_LAYOUT)
        self.assertEqual(assets["module.json"], (release.ROOT / "module.json").read_bytes())
        manifest = json.loads(assets["module.json"])
        self.assertEqual(manifest["id"], "spell-watch-cz")
        self.assertEqual(manifest["version"], release.VERSION)
        self.assertEqual(manifest["manifest"], "https://raw.githubusercontent.com/deathmanus/spell-watch/main/module.json")
        self.assertEqual(manifest["download"], "https://raw.githubusercontent.com/deathmanus/spell-watch/main/dist/v0.2.0/spell-watch-0.2.0.zip")
        with self.assertRaisesRegex(ValueError, "verified GitHub owner"):
            release.build("invalid/owner", "raw")

    def test_release_links(self):
        for layout, base, suffix in (
            ("releases", "https://github.com/example/spell-watch/releases/",
             ("latest/download/module.json", "download/v0.2.0/spell-watch-0.2.0.zip")),
            ("raw", "https://raw.githubusercontent.com/example/spell-watch/main/",
             ("module.json", "dist/v0.2.0/spell-watch-0.2.0.zip"))
        ):
            with self.subTest(layout=layout):
                assets = release.build("example", layout)
                self.assertEqual(assets, release.build("example", layout))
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
