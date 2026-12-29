# Spell Watch distribution

The Foundry installer reads the [stable manifest](https://raw.githubusercontent.com/deathmanus/spell-watch/main/module.json) on `main`. The manifest points to the installation ZIP in `dist/v0.2.0/`. That directory also holds an identical copy of the manifest and a checksum file. The versioned files stay in place across updates.

## Reproduce and verify

From a clean checkout, use Python 3.12 with the standard library. Use the same compression library when comparing the ZIP byte for byte. The build uses a fixed file list, order, timestamp and permissions. See [TESTING.md](TESTING.md) for the separate browser and integration checks.

```sh
python3 -B tests/release_test.py
python3 -B tools/release.py --output ../spell-watch-build
python3 -B tools/release.py --output ../spell-watch-build --verify-live
```

The first two commands run locally. The last command sends anonymous HTTPS requests to the stable manifest and its download URL. It checks the manifest, the archive checksum, file names, ZIP integrity and the embedded manifest. No step writes to GitHub.

## Publish an update

1. Bump the version in the manifest and builder, then update the version-specific links and tests. Keep the stable manifest URL and module ID unchanged.
2. Build into a fresh directory and test the extracted ZIP through the manifest. Review the file list and compare the root and embedded manifests.
3. Add the generated manifest, ZIP and checksums to a new versioned directory under `dist/`. Commit the new files, source and root manifest together. Leave previous versions in place.
4. After publishing to `main`, run the anonymous check again. Verify the public download before announcing the new version.

The installer uses [Foundry's Manifest URL option](https://foundryvtt.com/article/modules/). A [directory listing](https://foundryvtt.com/packages/) is a separate process.
