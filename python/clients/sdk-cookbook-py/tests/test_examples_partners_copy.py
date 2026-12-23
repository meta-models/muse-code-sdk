"""The examples partners copy, read from the examples themselves.

The journeys in this tree already have their own suites, but those suites
need host binaries and run on a schedule. Nothing ran the code in the
package READMEs at all, so a renamed option field, a client name the host
refuses, or a shell command missing the binary its recipe needs could ship
while every Python job stayed green.

This file is binary-free and derives every case at test time. A new README
fence, example file, or recipe enters it without anyone editing a list
here:

* a Python fence's imports, option fields, host arguments, client name,
  workspace root, and client/session/turn calls must exist on the shipped
  SDK surface;
* a fence that stands on its own (it needs no name from the prose around
  it) runs as a program, with a stub ``muse`` on ``PATH`` that refuses the
  shapes a real host refuses and answers a small session;
* a shell fence's packages, modules, paths, and recipe ids must exist, and
  a ``--only`` command must supply every binary that recipe declares;
* the quickstart's own flags refuse a typo or a contradiction instead of
  running the wrong mode.

The stub host is not evidence about a real host. It proves the copied
program still drives the SDK the way the page says it does; the journey
suites remain the real-host evidence.
"""

from __future__ import annotations

import ast
import builtins
import dataclasses
import importlib
import inspect
import os
import re
import subprocess
import sys
import textwrap
from pathlib import Path

import pytest

import muse_code
from cookbook_recipes.manifest import RECIPES
from cookbook_recipes.runner import HOST_ENV, Recipe

PROJECT_ROOT = Path(__file__).resolve().parents[3]
CLIENTS = PROJECT_ROOT / "clients"
READMES = tuple(sorted(CLIENTS.glob("*-py/README.md")))
EXAMPLES = tuple(sorted((CLIENTS / "sdk-py" / "examples").glob("*.py")))

# The names the pages use for the three objects a reader holds. This is the
# one judgment call in the file: everything checked through it comes from
# the fence itself.
_RECEIVERS = {
    "client": muse_code.MuseClient,
    "session": muse_code.Session,
    "turn": muse_code.Turn,
    "MuseClient": muse_code.MuseClient,
}
_HOST_COMMANDS = ("serve", "serve-fixture")
# What a host accepts as clientInfo.name, which the README teaches too:
# lowercase letters, digits and underscores, at most 64 characters. The
# rule lives here as a constant rather than being read from the wire
# schema, because that schema's reader inventory only shrinks and a new
# test can't join it. Callers use fullmatch, since the host checks every
# byte while match would let a trailing newline past the end.
_CLIENT_NAME = re.compile(r"[a-z0-9_]+")
_CLIENT_NAME_MAX = 64


def _fences(language: str) -> list[tuple[Path, int, str]]:
    found = []
    for readme in READMES:
        blocks = re.findall(
            rf"```{language}\n(.*?)```", readme.read_text(encoding="utf-8"), re.DOTALL
        )
        found.extend((readme, index, block) for index, block in enumerate(blocks))
    assert found, f"no {language} fences under {CLIENTS}/*-py/README.md"
    return found


def _label(case: tuple[Path, int, str]) -> str:
    return f"{case[0].parent.name}-fence{case[1]}"


def _check_surface(code: str, where: str) -> ast.Module:
    tree = ast.parse(textwrap.dedent(code))
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and (node.module or "").startswith("muse_code"):
            module = importlib.import_module(node.module or "")
            for alias in node.names:
                assert hasattr(module, alias.name), (
                    f"{where}: {node.module} has no {alias.name}"
                )
        elif isinstance(node, ast.Call):
            _check_call(node, where)
    return tree


def _check_call(node: ast.Call, where: str) -> None:
    keywords = {kw.arg: kw.value for kw in node.keywords if kw.arg}
    if isinstance(node.func, ast.Name):
        exported = getattr(muse_code, node.func.id, None)
        if exported is not None and dataclasses.is_dataclass(exported):
            fields = {field.name for field in dataclasses.fields(exported)}
            unknown = set(keywords) - fields
            assert not unknown, (
                f"{where}: {node.func.id} has no field(s) {sorted(unknown)}"
            )
    if isinstance(node.func, ast.Attribute) and isinstance(node.func.value, ast.Name):
        receiver = _RECEIVERS.get(node.func.value.id)
        if receiver is not None:
            assert hasattr(receiver, node.func.attr), (
                f"{where}: {receiver.__name__} has no {node.func.attr}()"
            )
            # Most fences are fragments a reader pastes into a program, so
            # they never run here. The method's own signature is what
            # catches a misspelled keyword in one, the same way the
            # dataclass fields catch it in an options call.
            method = getattr(receiver, node.func.attr)
            if callable(method):
                parameters = inspect.signature(method).parameters
                if not any(
                    p.kind is inspect.Parameter.VAR_KEYWORD for p in parameters.values()
                ):
                    unknown = set(keywords) - set(parameters)
                    assert not unknown, (
                        f"{where}: {receiver.__name__}.{node.func.attr}() has "
                        f"no keyword(s) {sorted(unknown)}"
                    )
    args = keywords.get("args")
    if isinstance(args, (ast.List, ast.Tuple)) and args.elts:
        first = args.elts[0]
        if isinstance(first, ast.Constant) and isinstance(first.value, str):
            assert first.value in _HOST_COMMANDS, (
                f"{where}: the host is spawned with {first.value!r}, "
                f"not one of {_HOST_COMMANDS}"
            )
    for key in ("client_info", "clientInfo"):
        info = keywords.get(key)
        if isinstance(info, ast.Dict):
            members = {
                k.value: v
                for k, v in zip(info.keys, info.values)
                if isinstance(k, ast.Constant)
            }
            name = members.get("name")
            if isinstance(name, ast.Constant) and isinstance(name.value, str):
                assert (
                    _CLIENT_NAME.fullmatch(name.value)
                    and len(name.value) <= _CLIENT_NAME_MAX
                ), f"{where}: a host refuses the client name {name.value!r}"
    for key in ("workspace_root", "workspaceRoot"):
        root = keywords.get(key)
        if isinstance(root, ast.Constant) and isinstance(root.value, str):
            assert root.value.startswith("/"), (
                f"{where}: workspace roots must be absolute, not {root.value!r}"
            )


def _free_names(tree: ast.Module) -> set[str]:
    bound = set(dir(builtins))
    loaded = set()
    for node in ast.walk(tree):
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            bound.update((a.asname or a.name).split(".")[0] for a in node.names)
        elif isinstance(node, ast.arg):
            bound.add(node.arg)
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            bound.add(node.name)
        elif isinstance(node, ast.ExceptHandler) and node.name:
            bound.add(node.name)
        elif isinstance(node, ast.Name):
            (loaded if isinstance(node.ctx, ast.Load) else bound).add(node.id)
    return loaded - bound


_PYTHON_FENCES = _fences("python")
_PROGRAMS = [
    case for case in _PYTHON_FENCES if not _free_names(ast.parse(textwrap.dedent(case[2])))
]


@pytest.mark.parametrize("case", _PYTHON_FENCES, ids=_label)
def test_readme_python_fence_uses_the_shipped_surface(case: tuple[Path, int, str]) -> None:
    _check_surface(case[2], _label(case))


@pytest.mark.parametrize("example", EXAMPLES, ids=lambda p: p.name)
def test_example_file_uses_the_shipped_surface(example: Path) -> None:
    code = example.read_text(encoding="utf-8")
    tree = _check_surface(code, example.name)
    # An example with a command line must at least answer --help, which
    # also proves the file imports cleanly as a program.
    if "ArgumentParser" in code:
        result = _run([sys.executable, str(example), "--help"], _env())
        assert result.returncode == 0, result.stderr
    assert tree.body, f"{example.name} is empty"


def _env(**extra: str) -> dict[str, str]:
    # CI editable-installs both packages; a tree run needs the same seam
    # conftest.py gives this process, handed to the child explicitly.
    env = dict(os.environ)
    env["PYTHONPATH"] = os.pathsep.join(
        str(CLIENTS / package / "src") for package in ("msp-py", "sdk-py")
    )
    env.update(extra)
    return env


def _run(argv: list[str], env: dict[str, str]) -> subprocess.CompletedProcess[str]:
    # Failure-only cap: every program here ends on a stub reply or --help.
    return subprocess.run(argv, env=env, capture_output=True, text=True, timeout=60)


def _stub_muse(directory: Path) -> None:
    """A stub ``muse serve``: strict about the shapes a host refuses, then
    happy to run one small session to completion."""
    host = directory / "muse"
    host.write_text(
        f"""#!{sys.executable}
import json, re, sys
assert sys.argv[1:] == ["serve"], sys.argv
SRC = {{"first": {{"id": "e-1", "sequence": 1}},
        "last": {{"id": "e-1", "sequence": 1}},
        "stream": {{"id": "str-1", "kind": "session"}}}}
turns = 0
def send(obj):
    print(json.dumps(obj), flush=True)
def refuse(request, message):
    send({{"jsonrpc": "2.0", "id": request["id"],
           "error": {{"code": -32602, "message": message,
                      "data": {{"kind": "invalidParams"}}}}}})
def note(method, params):
    send({{"jsonrpc": "2.0", "method": method,
           "params": {{"sessionId": "s-1", "sourceRange": SRC, **params}}}})
for line in sys.stdin:
    request = json.loads(line)
    method, params = request.get("method"), request.get("params") or {{}}
    if "id" not in request:
        continue
    if method == "initialize":
        if not (re.fullmatch({_CLIENT_NAME.pattern!r}, params["clientInfo"]["name"]) and len(params["clientInfo"]["name"]) <= {_CLIENT_NAME_MAX}):
            refuse(request, "clientInfo.name must be a machine identifier"); continue
        result = {{"serverInfo": {{"name": "stub", "version": "0"}},
                   "userAgent": "stub/0", "museHome": "/tmp/stub",
                   "platformFamily": "unix", "platformOs": "linux",
                   "schema": {{"version": 1,
                                "fingerprint": {muse_code.EXPECTED_SCHEMA_FINGERPRINT!r}}},
                   "grantedCapabilities": [], "experimentalApi": False,
                   "sessionDurability": "durable"}}
    elif method == "session/start":
        root = params.get("workspaceRoot")
        if root is not None and not root.startswith("/"):
            refuse(request, "workspaceRoot must be absolute"); continue
        result = {{"session": {{"sessionId": "s-1", "status": "idle"}},
                   "viewCursor": "v:0"}}
    elif method == "session/resume":
        result = {{"session": {{"sessionId": params["sessionId"], "status": "idle"}},
                   "viewCursor": "v:9", "history": {{"mode": "none", "items": []}},
                   "pendingRequests": []}}
    elif method == "session/read":
        result = {{"session": {{"sessionId": "s-1", "status": "idle"}}}}
    elif method == "turn/start":
        turns += 1
        turn = f"t-{{turns}}"
        send({{"jsonrpc": "2.0", "id": request["id"],
               "result": {{"commandId": params["commandId"], "disposition": "started",
                           "startedNewTurn": True, "status": "accepted",
                           "turnId": turn}}}})
        note("turn/started", {{"commandId": params["commandId"], "turnId": turn,
                                "viewCursor": f"v:{{turns}}1"}})
        note("item/completed",
             {{"viewCursor": f"v:{{turns}}2",
               "item": {{"itemId": f"a-{{turns}}", "kind": "agentMessage",
                         "revision": 1, "status": "completed", "turnId": turn,
                         "messagePhase": "finalAnswer", "text": "A stub answer."}}}})
        note("turn/completed",
             {{"turnId": turn, "terminal": "completed", "viewCursor": f"v:{{turns}}3",
               "usage": {{"inputTokens": 1, "outputTokens": 2}}}})
        continue
    else:
        send({{"jsonrpc": "2.0", "id": request["id"],
               "error": {{"code": -32601, "message": str(method),
                          "data": {{"kind": "methodNotFound"}}}}}}); continue
    send({{"jsonrpc": "2.0", "id": request["id"], "result": result}})
"""
    )
    host.chmod(0o755)


@pytest.mark.parametrize("case", _PROGRAMS, ids=_label)
def test_standalone_readme_program_runs(case: tuple[Path, int, str], tmp_path: Path) -> None:
    _stub_muse(tmp_path)
    program = tmp_path / "readme_program.py"
    program.write_text(case[2])
    env = _env(PATH=f"{tmp_path}{os.pathsep}{os.environ['PATH']}")
    result = _run([sys.executable, str(program)], env)
    assert result.returncode == 0, f"{_label(case)} failed:\n{result.stdout}\n{result.stderr}"
    assert result.stdout.strip(), f"{_label(case)} printed nothing"


def _package_names() -> set[str]:
    names = set()
    for manifest in CLIENTS.glob("*/pyproject.toml"):
        match = re.search(r'^name = "([^"]+)"', manifest.read_text(), re.MULTILINE)
        if match:
            names.add(match.group(1))
    return names


@pytest.mark.parametrize("case", _fences("sh"), ids=_label)
def test_readme_shell_command_names_things_that_exist(case: tuple[Path, int, str]) -> None:
    where, command = _label(case), case[2]
    for package in re.findall(r"pip install ([\w.-]+)", command):
        assert package in _package_names(), f"{where}: no package named {package}"
    for module in re.findall(r"python3 -m ([\w.]+)", command):
        if module == "pytest":
            continue
        assert any(
            (src / module.split(".")[0]).is_dir() for src in CLIENTS.glob("*-py/src")
        ), f"{where}: no module named {module}"
    for path in re.findall(r"(?:PYTHONPATH=|pytest )(clients/[\w./-]+)", command):
        assert (PROJECT_ROOT / path).exists(), f"{where}: {path} does not exist"
    for recipe_id in re.findall(r"--only ([\w-]+)", command):
        recipe = next((r for r in RECIPES if r.id == recipe_id), None)
        assert recipe is not None, f"{where}: no recipe with id {recipe_id}"
        for need in recipe.needs:
            assert f"{HOST_ENV[need]}=" in command, (
                f"{where}: {recipe_id} needs {HOST_ENV[need]}, and the "
                "command doesn't supply it"
            )


@pytest.mark.parametrize("recipe", RECIPES, ids=[r.id for r in RECIPES])
def test_recipe_declares_the_hosts_it_uses(recipe: Recipe) -> None:
    # The skip-or-run decision reads `needs`, so a recipe that reached for
    # a binary it didn't declare would crash where CI meant to skip it,
    # and one that declared a binary it never touches would skip for free.
    used = {
        node.attr
        for node in ast.walk(ast.parse(inspect.getsource(recipe.run)))
        if isinstance(node, ast.Attribute)
        and isinstance(node.value, ast.Name)
        and node.value.id == "hosts"
        and node.attr in HOST_ENV
    }
    assert used == set(recipe.needs), (
        f"{recipe.id} declares {sorted(recipe.needs)} and uses {sorted(used)}"
    )


@pytest.mark.parametrize(
    "argv",
    [
        ["--bin", "/no-such-muse", "--no-providr"],
        ["--bin", "/no-such-muse", "--sync", "--no-provider"],
        ["--bin"],
    ],
)
def test_quickstart_refuses_flags_it_does_not_know(argv: list[str]) -> None:
    from quickstart_journey.__main__ import main

    with pytest.raises(SystemExit) as exit_:
        main(argv)
    assert exit_.value.code == 2


@pytest.mark.parametrize(
    ("argv", "mode", "muse_bin"),
    [
        (["--bin=/x", "--no-provider"], "no_provider", "/x"),
        (["--bin", "/x", "--sync"], "sync", "/x"),
        ([], "configured", "/from-env"),
    ],
)
def test_quickstart_good_flags_pick_the_mode(
    argv: list[str], mode: str, muse_bin: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Refusing bad flags isn't enough: swapping two branches in main()
    # would hand the reader a green report for a run they didn't ask for.
    import types

    from quickstart_journey import __main__ as cli

    runs: list[tuple[str, str]] = []
    result = types.SimpleNamespace(
        report=types.SimpleNamespace(ok=True),
        base_url="http://127.0.0.1",
        catalog_gets=0,
        scripted_tool_calls=0,
    )

    async def no_provider(options):
        runs.append(("no_provider", options.muse_bin))
        return result.report

    async def configured(path: str):
        runs.append(("configured", path))
        return result

    def sync(path: str):
        runs.append(("sync", path))
        return result

    monkeypatch.setenv("MUSE_BIN", "/from-env")
    monkeypatch.setattr(cli, "run_journey", no_provider)
    monkeypatch.setattr(cli, "run_configured_journey", configured)
    monkeypatch.setattr(cli, "run_configured_sync_journey", sync)
    monkeypatch.setattr(cli, "format_report", lambda report: "report")
    assert cli.main(argv) == 0
    assert runs == [(mode, muse_bin)]


def test_quickstart_needs_a_binary(monkeypatch: pytest.MonkeyPatch) -> None:
    from quickstart_journey.__main__ import main

    monkeypatch.delenv("MUSE_BIN", raising=False)
    with pytest.raises(SystemExit) as exit_:
        main([])
    assert exit_.value.code == 2
