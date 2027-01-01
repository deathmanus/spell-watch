# Spell Watch distribution

Foundry reads the [stable manifest](https://raw.githubusercontent.com/deathmanus/spell-watch/main/module.json) on `main`. Its download URL selects one ZIP in `dist/v<VERSION>/`. Each release directory contains that ZIP, an identical copy of the root manifest and `SHA256SUMS`. Keep previous releases intact.

## Check the published version

Use Python 3.12 with the standard library. Run the offline tests first. The second command reads the tracked release and makes two anonymous HTTPS requests. For later releases, use the version directory selected by the root manifest.

```sh
python3 -B tests/release_test.py
python3 -B tools/release.py --output dist/v0.2.0 --verify-live
```

The check compares the root, stored, embedded and downloaded manifests. It validates both checksums, ZIP integrity and the exact nine installation files. Newer source changes can exist on `main` while the published archive stays fixed. The live check uses the stored bytes and never rebuilds them. Neither command publishes files.

### Published versions keep their installer URLs

For a version already in `dist/`, the builder rejects a different `--owner` or `--layout releases` if it changes the installer URLs. This applies even when `--output` points outside the repository and also when using `--verify-live`. Keep the original owner and layout for verification. Use a new, unpublished version to test alternative URLs.

## Check a private candidate

Keep private builds outside `dist/`. A suffix such as `-rc.1` belongs to the full version in the manifests, guide examples, directory name and ZIP name. The offline tests exercise a synthetic prerelease entirely in memory. They do not contact GitHub. Use `--verify-live` only for a published version. A local build does not change the public installer.

## Prepare a new version

1. Update `VERSION` in `tools/release.py`, the root manifest version and its download URL. Keep the module ID and stable URL. Update the guide headings, installer links, checksum link and the example above. Retain accurate historical notes.
2. Review the compatibility checks before changing the supported range. Foundry starts at 14.371 and D&D 5e at 6.1.2. Midi-QOL is optional. The builder checks literal URLs in the payload. Review any new documentation source before extending the list. The offline check cannot establish anonymous access.
3. Run `python3 -B tools/release.py --output ../spell-watch-build` in a clean checkout with a fresh output directory. The builder refuses changed bytes under a published version. Use the original source and compression library for byte-for-byte reproduction.
4. Copy the three generated files to the new version directory under `dist/`. Repeat the build command to compare the staged bytes with a clean build. Run `python3 -B tests/release_test.py` again. Check the diff and perform the [integration checks](TESTING.md) on an isolated installation through [Manifest URL](https://foundryvtt.com/article/modules/). Keep test fixtures and private addresses out of all packaged files.
5. Commit the source, root manifest and new directory together. After approved publication on `main`, repeat the anonymous check before announcing the release. A [directory listing](https://foundryvtt.com/packages/) is a separate process.
