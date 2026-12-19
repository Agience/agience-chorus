# Agent brief: agience-chorus

Read this before changing anything here. [CONTRIBUTING.md](CONTRIBUTING.md) is the same guide for
people.

## What this repository is

Chorus is a set of MCP services, each holding the tools of one domain (`src/agience_chorus/<name>/`,
each with a `server.py` that declares its `PERSONA`), served from one host or one at a time.
`src/agience_chorus/astra/web` is the Agience web app. [README.md](README.md) says what each service
does and how to run them.

## Run the tests

No keys, accounts or services are needed.

```bash
python -m venv .venv && . .venv/bin/activate    # Windows: py -m venv .venv; .venv\Scripts\activate
pip install -e '.[all,dev]' agience-ember
python -m pytest -q src tests --rootdir=src
```

`--rootdir=src` keeps each service's own `pyproject.toml` from taking over pytest's root, so the
shared `src/conftest.py` loads. Some tests call the agent runtime, `agience-ember`, which the
install line adds; it is not a dependency of the package itself.

The web app has its own checks, as CI runs them (Node at the version `.github/workflows/ci.yml`
names): `scripts/ci-web.sh src/agience_chorus/astra/web` installs, builds, tests and lints it.

## Where the design lives

The specification is in [agience-pharos](https://github.com/Agience/agience-pharos):

- `design/architecture.md` and `design/components.md`: what each part of Agience is for.
- `features/prism-protocol.md`: how a service and its callers speak.
- `features/routing-tenancy-and-docs.md`: how a call reaches a service, and for whom.
- `design/ownership-from-containment.md`: who may read and write what.

A change that disagrees with the design changes the design document in the same pull request, or
says why the design is wrong.

## Rules for a change

- A fix comes with a test that fails before it and passes after.
- Prefer removing or generalizing the code that failed over adding a special case for one input.
- Test file names are unique across the services: `src/tests/test_no_duplicate_test_basenames.py`
  fails on a second file of the same name.
- Docstrings and comments say what the code does now, not how it got there.
- Plain language and short sentences, in code, docs and commit messages.
- No secrets, keys, tokens, email addresses, host names or personal data in code, tests, fixtures
  or logs. Tests use generated keys and made-up names.
- Sign off each commit (`git commit -s`) for the [DCO](https://developercertificate.org/), and sign
  the CLA ([CLA.md](CLA.md)): the project is dual-licensed.
