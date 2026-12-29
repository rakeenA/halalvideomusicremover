# Contributing

**Something doesn't work on a site?** That is the most useful report there is. [Open an issue](https://github.com/rakeenA/halalvideomusicremover/issues/new/choose) and say which site, and what the sign on the video said.

**Found a security or privacy problem?** Please don't write the details in a public issue. Open one that only says you found something, and we'll agree on a private way to talk.

**Changing the code**

1. `node tools/build.mjs`, then load `extension/` in `chrome://extensions`.
2. Make the change. The rule that comes before all others: when cleaning ends without the viewer asking for it, the tab goes quiet. It never plays its music.
3. Add a test that fails without your change. Most things can be tested without a browser; [docs/testing.md](docs/testing.md) shows how.
4. `node --test test/*.test.mjs`, then open a pull request.

Please open an issue before adding a dependency, a permission or a network request. So far there is one dependency, and nothing is ever sent.

By contributing you agree that your work is published under [GPL-3.0](LICENSE).
