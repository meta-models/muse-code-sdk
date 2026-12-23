"""The shipped SDK stays on the protocol, and this test derives the proof.

The claim a reader of ``muse_code`` should be able to trust is narrow: the
library reaches Muse through one spawned host speaking MSP over stdio, and
it reads no session files, config, or other private store on the side. A
test that compared the tree against a committed list of files or a count of
calls would guard the list rather than the claim, and it would red every
diff that merely moved a module. This test takes the other direction. It
walks ``src``, parses every Python module, and derives each touch of a
file, a process, the environment, or the network from the code that is
actually there.

Only the judgment is committed, in ``_DISPOSITION`` below. Its keys name a
symbol and an operation, never a path, so moving a function to another
module changes nothing here. The check also runs one way only: a derived
touch needs an explanation, while an explanation whose touch has been
deleted is simply unused and reds nothing. A new touch, a touch that
appears in a symbol nobody explained, or an import the vocabulary below
cannot classify is what fails, and the failure names it so a reviewer can
decide whether the boundary really should grow.

What this cannot see matters as much as what it can. It reads syntax, not
behavior, so it says nothing about what the spawned host itself does once
the caller's arguments reach it, and the two declared dependencies run
outside its view. Objects the caller hands in are the caller's to own: the
test follows how a path or a process was acquired, not every ordinary
method name someone might call on one afterwards. Determined obfuscation,
such as assembling code or names at run time from ordinary strings, is
refused where it needs a dynamic builtin, but no source scan can promise
to catch a program that is trying to hide. The guard is here for the
ordinary later change that quietly adds a private-store read or a second
process, which is the regression that can actually happen by accident.
"""

from __future__ import annotations

import ast
from dataclasses import dataclass, field
from pathlib import Path

SRC = Path(__file__).resolve().parents[1] / "src"

# The whole judgment, keyed sparsely by (symbol, operation). The symbols
# carry no module, because a module move is not a boundary change.
_DISPOSITION: dict[tuple[str, str], str] = {
    ("discover_muse_bin", "shutil.which"): (
        "Host discovery looks for the muse binary on PATH when the caller "
        "gave no explicit path. The library reads no other environment."
    ),
    ("MuseServeChild.spawn", "asyncio.create_subprocess_exec"): (
        "The one spawned host: the command, arguments, working directory, "
        "and environment are the caller's, and the call must pipe all "
        "three standard streams so MSP runs over stdio."
    ),
    ("MuseServeChild.spawn", "sys.platform"): (
        "Choosing a process group on POSIX or a windowless child on "
        "Windows needs the platform name and nothing else."
    ),
    ("ChildStdioTransport._signal", "sys.platform"): (
        "The close ladder only signals a process group where the spawn "
        "could have created one."
    ),
    ("ChildStdioTransport._signal", "os.killpg"): (
        "Closing the spawned host signals its own process group, so a "
        "helper the host started cannot outlive the connection."
    ),
    ("ChildStdioTransport._signal", "send_signal"): (
        "The direct-child fallback when the group signal cannot be "
        "delivered, usually because the group is already gone."
    ),
    ("transcript_dirs", "iterdir"): (
        "Listing the transcript directory the caller named."
    ),
    ("transcript_dirs", "is_file"): (
        "Checking which of that directory's entries carry a transcript."
    ),
    ("load_transcript", "read_text"): (
        "Reading the transcript inside the directory the caller named."
    ),
}

# Modules whose operations cannot name a file, a process, an environment
# value, or a network endpoint. The clock, operating-system randomness for
# message ids, and warning emission sit here on purpose: none of them is a
# route to Muse or to its state. Anything outside this set, the checked
# set, and the declared dependencies is an unclassified import and fails
# until someone classifies it, which is how the test avoids carrying a
# list of every dangerous module Python ships.
_NO_ENDPOINT_MODULES = frozenset(
    "__future__ abc bisect collections contextlib dataclasses decimal enum "
    "fractions functools heapq itertools json math re secrets statistics string "
    "textwrap time typing typing_extensions unicodedata warnings weakref".split()
)
# Modules that mix ordinary work with boundary touches, so the test judges
# each qualified use instead of the import alone.
_CHECKED_MODULES = frozenset(
    "asyncio codecs inspect os pathlib shutil signal sys threading".split()
)
# The package's declared runtime dependencies. Their own internals are
# outside this test's view, as the module docstring says.
_DEPENDENCIES = frozenset({"muse_code_msp", "pydantic"})

_ASYNCIO_TOUCHES = frozenset(
    "create_subprocess_exec create_subprocess_shell open_connection "
    "open_unix_connection start_server start_unix_server".split()
)
_INSPECT_TOUCHES = frozenset(
    "findsource getfile getmodule getsource getsourcefile getsourcelines".split()
)
_SIGNAL_TOUCHES = frozenset(
    "alarm pause pthread_kill raise_signal set_wakeup_fd setitimer signal "
    "sigtimedwait sigwait sigwaitinfo".split()
)
# Method names that only a path really owns. Ordinary names a session or a
# stream also uses stay out; acquiring the path is the boundary, and that
# part the test derives from imports, constructors, and provenance.
_FILE_METHODS = frozenset(
    "expanduser glob hardlink_to is_dir is_file is_symlink iterdir lstat mkdir "
    "read_bytes read_text readlink rglob rmdir symlink_to unlink write_bytes "
    "write_text".split()
)
_PROCESS_METHODS = frozenset({"kill", "send_signal", "terminate"})
# Event-loop methods that open a connection, a server, a socket, or a
# process, or hand work to another thread or process pool.
_LOOP_TOUCH_METHODS = frozenset(
    "add_reader add_writer connect_accepted_socket create_connection "
    "create_datagram_endpoint create_server create_unix_connection "
    "create_unix_server run_in_executor sendfile sock_accept sock_connect "
    "sock_recv sock_recv_into sock_recvfrom sock_sendall sock_sendto "
    "subprocess_exec subprocess_shell".split()
)
_BUILTIN_TOUCHES = frozenset({"input", "open"})
_DYNAMIC_BUILTINS = frozenset(
    "__import__ breakpoint compile eval exec globals vars".split()
)
_DYNAMIC_DUNDERS = frozenset(
    "__builtins__ __globals__ __import__ __loader__ __subclasses__".split()
)
_PATH_TYPES = frozenset({"Path", "PosixPath", "WindowsPath"})

_Function = (ast.FunctionDef, ast.AsyncFunctionDef)


@dataclass
class _Module:
    name: str
    path: Path
    tree: ast.Module
    external: dict[str, str] = field(default_factory=dict)
    internal_modules: dict[str, str] = field(default_factory=dict)
    internal_names: dict[str, tuple[str, str]] = field(default_factory=dict)


def _module_name(src: Path, path: Path) -> str:
    parts = list(path.relative_to(src).parts)
    parts[-1] = path.stem
    if parts[-1] == "__init__":
        parts.pop()
    return ".".join(parts)


def _load(src: Path) -> tuple[dict[str, _Module], list[str]]:
    findings: list[str] = []
    modules: dict[str, _Module] = {}
    for path in sorted(src.rglob("*")):
        # Bytecode and the editable install's own metadata are build
        # litter in this tree, not shipped source someone chose.
        if not path.is_file() or any(
            part == "__pycache__" or part.endswith(".egg-info") for part in path.parts
        ):
            continue
        if path.suffix != ".py" and path.name != "py.typed":
            findings.append(
                f"{path.relative_to(src)}: the shipped source tree carries "
                "Python modules and the typing marker only, so a bundled "
                "binary or data file needs a boundary decision"
            )
        elif path.suffix == ".py":
            name = _module_name(src, path)
            modules[name] = _Module(name, path, ast.parse(path.read_text(encoding="utf-8")))
    return modules, findings


def _classify_import(
    src: Path, module: _Module, node: ast.AST, root: str, findings: list[str]
) -> None:
    if root not in _NO_ENDPOINT_MODULES | _CHECKED_MODULES | _DEPENDENCIES:
        findings.append(
            f"{module.path.relative_to(src)}:{node.lineno}: import of "
            f"unclassified module {root!r}; classify what it can reach "
            "before the SDK depends on it"
        )


def _resolve_imports(src: Path, modules: dict[str, _Module], findings: list[str]) -> None:
    packages = {name.split(".")[0] for name in modules}
    for module in modules.values():
        for node in ast.walk(module.tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    root = alias.name.split(".")[0]
                    local = alias.asname or root
                    if root in packages:
                        module.internal_modules[local] = alias.name if alias.asname else root
                    else:
                        _classify_import(src, module, node, root, findings)
                        module.external[local] = alias.name if alias.asname else root
            elif isinstance(node, ast.ImportFrom):
                if node.level:
                    anchor = module.name.split(".")
                    # A package's own __init__ is the package, so a dotted
                    # module below it drops one more component per dot.
                    if module.path.stem != "__init__":
                        anchor.pop()
                    base_parts = anchor[: len(anchor) - node.level + 1]
                    base = ".".join([*base_parts, *([node.module] if node.module else [])])
                else:
                    base = node.module or ""
                for alias in node.names:
                    local = alias.asname or alias.name
                    if alias.name == "*":
                        findings.append(
                            f"{module.path.relative_to(src)}:{node.lineno}: a star "
                            "import hides which names entered the module, so the "
                            "boundary cannot be derived"
                        )
                    elif base.split(".")[0] in packages:
                        if f"{base}.{alias.name}" in modules:
                            module.internal_modules[local] = f"{base}.{alias.name}"
                        else:
                            module.internal_names[local] = (base, alias.name)
                    else:
                        _classify_import(src, module, node, base.split(".")[0], findings)
                        module.external[local] = f"{base}.{alias.name}"


def _external_for_name(
    modules: dict[str, _Module], module: _Module, name: str, seen: frozenset = frozenset()
) -> str | None:
    # Follow a name this package imported from itself, because re-exporting
    # a checked module through a sibling must not launder it.
    if name in module.external:
        return module.external[name]
    origin = module.internal_names.get(name)
    if origin is None or (module.name, name) in seen or origin[0] not in modules:
        return None
    return _external_for_name(
        modules, modules[origin[0]], origin[1], seen | {(module.name, name)}
    )


def _qualified(modules: dict[str, _Module], module: _Module, expr: ast.expr) -> str | None:
    parts: list[str] = []
    current: ast.expr = expr
    while isinstance(current, ast.Attribute):
        parts.append(current.attr)
        current = current.value
    parts.reverse()
    if not isinstance(current, ast.Name):
        return None
    external = _external_for_name(modules, module, current.id)
    if external is not None:
        return ".".join([external, *parts])
    target = module.internal_modules.get(current.id)
    if target is None:
        return None
    while parts and f"{target}.{parts[0]}" in modules:
        target = f"{target}.{parts.pop(0)}"
    if not parts or target not in modules:
        return None
    external = _external_for_name(modules, modules[target], parts[0])
    return ".".join([external, *parts[1:]]) if external is not None else None


def _touch_operation(qualified: str, *, called: bool) -> str | None:
    parts = qualified.split(".")
    root, rest = parts[0], parts[1:]
    if root in {"os", "shutil", "sys"} and rest:
        # Every attribute of these three is an environment, file, or
        # process reach worth explaining, sys.platform included.
        return ".".join(parts[:2])
    if not rest:
        return None
    if root == "asyncio" and rest[0] in _ASYNCIO_TOUCHES:
        return ".".join(parts[:2])
    if root == "codecs" and rest[0] == "open":
        return "codecs.open"
    if root == "inspect" and rest[0] in _INSPECT_TOUCHES:
        return ".".join(parts[:2])
    if root == "signal" and rest[0] in _SIGNAL_TOUCHES:
        return ".".join(parts[:2])
    if root == "threading" and rest[0] == "Thread":
        return "threading.Thread"
    if root == "pathlib" and rest[0] in _PATH_TYPES and (len(rest) > 1 or called):
        # Naming the type in an annotation touches nothing. Constructing
        # one, or asking it for a home or working directory, does.
        return ".".join(parts[:3])
    return None


def _params(func: ast.FunctionDef | ast.AsyncFunctionDef) -> list[tuple[str, ast.expr | None]]:
    args = func.args
    positional = [*args.posonlyargs, *args.args]
    defaults: list[ast.expr | None] = [None] * (len(positional) - len(args.defaults))
    defaults.extend(args.defaults)
    params = [(a.arg, d) for a, d in zip(positional, defaults)]
    params.extend((a.arg, d) for a, d in zip(args.kwonlyargs, args.kw_defaults))
    for extra in (args.vararg, args.kwarg):
        if extra is not None:
            params.append((extra.arg, None))
    return params


def _scope_nodes(body: list[ast.stmt]) -> list[ast.AST]:
    # One scope's nodes, stopping at nested functions and classes because
    # their assignments belong to them.
    nodes: list[ast.AST] = []
    stack: list[ast.AST] = list(body)
    while stack:
        node = stack.pop()
        nodes.append(node)
        if isinstance(node, (*_Function, ast.ClassDef, ast.Lambda)):
            continue
        stack.extend(ast.iter_child_nodes(node))
    return nodes


def _target_names(target: ast.expr) -> set[str]:
    if isinstance(target, ast.Name):
        return {target.id}
    if isinstance(target, (ast.Tuple, ast.List)):
        return set().union(*(_target_names(item) for item in target.elts), set())
    return set()


def _safe_join(expr: ast.expr, names: set[str]) -> bool:
    if isinstance(expr, ast.Name):
        return expr.id in names
    if isinstance(expr, ast.Constant) and isinstance(expr.value, str):
        value = expr.value
        return not value.startswith(("/", "\\", "~")) and ".." not in value.split("/")
    return False


def _is_caller_path(expr: ast.expr, names: set[str]) -> bool:
    if isinstance(expr, ast.Name):
        return expr.id in names
    if isinstance(expr, ast.BinOp) and isinstance(expr.op, ast.Div):
        return _is_caller_path(expr.left, names) and _safe_join(expr.right, names)
    if isinstance(expr, ast.Subscript):
        return _is_caller_path(expr.value, names)
    if isinstance(expr, ast.Call) and isinstance(expr.func, ast.Attribute):
        return (
            expr.func.attr == "joinpath"
            and _is_caller_path(expr.func.value, names)
            and all(_safe_join(arg, names) for arg in expr.args)
        )
    return False


def _is_caller_iterable(expr: ast.expr, names: set[str]) -> bool:
    if _is_caller_path(expr, names):
        return True
    if not isinstance(expr, ast.Call):
        return False
    if isinstance(expr.func, ast.Attribute) and expr.func.attr in {"glob", "iterdir", "rglob"}:
        return _is_caller_path(expr.func.value, names)
    return (
        isinstance(expr.func, ast.Name)
        and expr.func.id in {"list", "sorted", "tuple"}
        and bool(expr.args)
        and _is_caller_iterable(expr.args[0], names)
    )


def _caller_names(
    func: ast.FunctionDef | ast.AsyncFunctionDef, enclosing: set[str]
) -> set[str]:
    # A path is the caller's when it traces back to a parameter the caller
    # had to supply, or to entries of a directory the caller named. A
    # parameter with a built-in default does not qualify, since the library
    # chose that value, and neither do self and cls.
    names = set(enclosing)
    for name, default in _params(func):
        if name not in {"cls", "self"} and (
            default is None or (isinstance(default, ast.Constant) and default.value is None)
        ):
            names.add(name)
    nodes = _scope_nodes(func.body)
    changed = True
    while changed:
        changed = False
        for node in nodes:
            pairs: list[tuple[ast.expr, ast.expr | None]] = []
            if isinstance(node, ast.Assign):
                pairs = [(target, node.value) for target in node.targets]
            elif isinstance(node, (ast.AnnAssign, ast.NamedExpr)):
                pairs = [(node.target, node.value)]
            elif isinstance(node, (ast.AsyncFor, ast.For, ast.comprehension)):
                pairs = [(node.target, node.iter)]
            for target, value in pairs:
                if value is not None and _is_caller_iterable(value, names):
                    before = len(names)
                    names |= _target_names(target)
                    changed = changed or len(names) != before
    return names


def _defined_names(body: list[ast.stmt]) -> set[str]:
    names: set[str] = set()
    for node in _scope_nodes(body):
        if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Store):
            names.add(node.id)
        elif isinstance(node, (*_Function, ast.ClassDef)):
            names.add(node.name)
    return names


class _Scanner:
    def __init__(self, src: Path, modules: dict[str, _Module]) -> None:
        self.src = src
        self.modules = modules
        self.findings: list[str] = []
        self.definitions: dict[str, list[str]] = {}

    def scan(self, module: _Module) -> None:
        defined = _defined_names(module.tree.body)
        defined |= set(module.external) | set(module.internal_modules)
        defined |= set(module.internal_names)
        for node in module.tree.body:
            self.visit(module, node, "", set(), defined)

    def record(
        self, module: _Module, node: ast.AST, symbol: str, operation: str
    ) -> bool:
        if (symbol, operation) in _DISPOSITION:
            return True
        self.findings.append(
            f"{module.path.relative_to(self.src)}:{node.lineno}: "
            f"{symbol or '<module>'} reaches {operation}, and no disposition "
            "entry explains that touch"
        )
        return False

    def visit(
        self,
        module: _Module,
        node: ast.AST,
        symbol: str,
        caller: set[str],
        defined: set[str],
        *,
        annotation: bool = False,
    ) -> None:
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            return
        if isinstance(node, ast.ClassDef):
            inner = f"{symbol}.{node.name}" if symbol else node.name
            self.definitions.setdefault(inner, []).append(
                f"{module.path.relative_to(self.src)}:{node.lineno}"
            )
            for child in [*node.decorator_list, *node.bases]:
                self.visit(module, child, inner, caller, defined)
            body_defined = defined | _defined_names(node.body)
            for child in node.body:
                self.visit(module, child, inner, caller, body_defined)
            return
        if isinstance(node, _Function):
            inner = f"{symbol}.{node.name}" if symbol else node.name
            self.definitions.setdefault(inner, []).append(
                f"{module.path.relative_to(self.src)}:{node.lineno}"
            )
            arguments = node.args
            annotations = [
                a.annotation
                for a in [*arguments.posonlyargs, *arguments.args, *arguments.kwonlyargs]
                if a.annotation is not None
            ]
            if node.returns is not None:
                annotations.append(node.returns)
            for child in annotations:
                self.visit(module, child, inner, caller, defined, annotation=True)
            defaults = [*arguments.defaults, *(d for d in arguments.kw_defaults if d)]
            for child in [*node.decorator_list, *defaults]:
                self.visit(module, child, inner, caller, defined)
            body_defined = defined | {name for name, _ in _params(node)}
            body_defined |= _defined_names(node.body)
            body_caller = _caller_names(node, caller)
            for child in node.body:
                self.visit(module, child, inner, body_caller, body_defined)
            return
        if isinstance(node, ast.AnnAssign):
            self.visit(module, node.annotation, symbol, caller, defined, annotation=True)
            self.visit(module, node.target, symbol, caller, defined)
            if node.value is not None:
                self.visit(module, node.value, symbol, caller, defined)
            return
        if isinstance(node, ast.Call):
            self.visit_call(module, node, symbol, caller, defined)
            return
        if isinstance(node, ast.Attribute):
            qualified = _qualified(self.modules, module, node)
            if qualified is not None:
                operation = _touch_operation(qualified, called=False)
                if operation is not None:
                    self.record(module, node, symbol, operation)
                return
            if node.attr in _DYNAMIC_DUNDERS:
                self.record(module, node, symbol, node.attr)
            self.visit(module, node.value, symbol, caller, defined, annotation=annotation)
            return
        if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Load):
            qualified = _external_for_name(self.modules, module, node.id)
            if qualified is None:
                return
            operation = _touch_operation(qualified, called=False)
            parts = qualified.split(".")
            if operation is not None:
                self.record(module, node, symbol, operation)
            elif parts[0] in _CHECKED_MODULES and (
                len(parts) == 1 or (parts[-1] in _PATH_TYPES and not annotation)
            ):
                # Passing a checked module or the path type around as a value
                # would move its touches where this scan cannot follow.
                self.record(module, node, symbol, qualified)
            return
        for child in ast.iter_child_nodes(node):
            self.visit(module, child, symbol, caller, defined, annotation=annotation)

    def visit_call(
        self,
        module: _Module,
        node: ast.Call,
        symbol: str,
        caller: set[str],
        defined: set[str],
    ) -> None:
        func = node.func
        if (
            isinstance(func, ast.Name)
            and func.id in {"getattr", "hasattr"}
            and func.id not in defined
        ):
            self.visit_getattr(module, node, symbol, caller, defined)
            return
        qualified = _qualified(self.modules, module, func) if isinstance(
            func, (ast.Attribute, ast.Name)
        ) else None
        if qualified is not None:
            operation = _touch_operation(qualified, called=True)
            if operation is not None and self.record(module, node, symbol, operation):
                if operation == "asyncio.create_subprocess_exec":
                    self.check_spawn(module, node, symbol)
        elif isinstance(func, ast.Attribute):
            method = func.attr
            if method in _FILE_METHODS:
                self.record(module, node, symbol, method)
                if not _is_caller_path(func.value, caller):
                    self.findings.append(
                        f"{module.path.relative_to(self.src)}:{node.lineno}: "
                        f"{symbol or '<module>'} calls {method} on a path that "
                        "does not trace back to a caller-supplied parameter"
                    )
            elif method in _PROCESS_METHODS | _LOOP_TOUCH_METHODS:
                self.record(module, node, symbol, method)
            elif method in _DYNAMIC_DUNDERS:
                self.record(module, node, symbol, method)
            self.visit(module, func.value, symbol, caller, defined)
        elif isinstance(func, ast.Name):
            if func.id in _BUILTIN_TOUCHES | _DYNAMIC_BUILTINS and func.id not in defined:
                self.record(module, node, symbol, func.id)
            elif func.id in {"delattr", "setattr"} and func.id not in defined:
                self.record(module, node, symbol, func.id)
        else:
            self.visit(module, func, symbol, caller, defined)
        for arg in [*node.args, *(kw.value for kw in node.keywords)]:
            self.visit(module, arg, symbol, caller, defined)

    def visit_getattr(
        self,
        module: _Module,
        node: ast.Call,
        symbol: str,
        caller: set[str],
        defined: set[str],
    ) -> None:
        # A literal attribute name stays derivable, so reaching a checked
        # module through getattr judges exactly like dotted access. A
        # computed name hides the touch and fails on its own.
        if len(node.args) < 2 or not (
            isinstance(node.args[1], ast.Constant) and isinstance(node.args[1].value, str)
        ):
            self.findings.append(
                f"{module.path.relative_to(self.src)}:{node.lineno}: "
                f"{symbol or '<module>'} looks up a computed attribute name, "
                "so the boundary cannot be derived from the source"
            )
            for arg in node.args:
                self.visit(module, arg, symbol, caller, defined)
            return
        target = node.args[0]
        qualified = (
            _qualified(self.modules, module, target)
            if isinstance(target, (ast.Attribute, ast.Name))
            else None
        )
        if qualified is not None:
            operation = _touch_operation(f"{qualified}.{node.args[1].value}", called=False)
            if operation is not None:
                self.record(module, node, symbol, operation)
        else:
            self.visit(module, target, symbol, caller, defined)
        for arg in [*node.args[2:], *(kw.value for kw in node.keywords)]:
            self.visit(module, arg, symbol, caller, defined)

    def check_spawn(self, module: _Module, node: ast.Call, symbol: str) -> None:
        # The disposition says MSP runs over the child's stdio. Inheriting
        # any of the three streams would quietly give the host the embedding
        # program's terminal instead, so the shape is part of the proof.
        keywords = {kw.arg: kw.value for kw in node.keywords if kw.arg}
        for stream in ("stdin", "stdout", "stderr"):
            value = keywords.get(stream)
            piped = value is not None and (
                _qualified(self.modules, module, value) == "asyncio.subprocess.PIPE"
            )
            if not piped:
                self.findings.append(
                    f"{module.path.relative_to(self.src)}:{node.lineno}: {symbol} "
                    f"does not pipe {stream}, so the spawned host would not be "
                    "reached only over stdio"
                )


def _boundary_findings(src: Path) -> list[str]:
    modules, findings = _load(src)
    if not modules:
        return [f"{src}: no Python modules found, so there is no boundary to prove"]
    _resolve_imports(src, modules, findings)
    scanner = _Scanner(src, modules)
    for module in modules.values():
        scanner.scan(module)
    # Symbol keys are what make a module move free, and uniqueness is what
    # keeps them honest: a second definition of an explained symbol must
    # not inherit the first one's explanation.
    explained = {symbol for symbol, _ in _DISPOSITION}
    for symbol in sorted(explained):
        places = scanner.definitions.get(symbol, [])
        if len(places) > 1:
            findings.append(
                f"{symbol} is defined more than once ({', '.join(places)}), "
                "so its disposition would explain code nobody reviewed"
            )
    return sorted([*findings, *scanner.findings])


def test_the_shipped_sdk_stays_on_stdio_and_caller_named_transcripts() -> None:
    findings = _boundary_findings(SRC)
    assert not findings, (
        "the shipped SDK gained a file, process, environment, or network "
        "touch that nobody explained:\n" + "\n".join(findings)
    )
    assert all(text.strip() for text in _DISPOSITION.values())


def _write_tree(tmp_path: Path, files: dict[str, str]) -> Path:
    src = tmp_path / "src"
    for relative, body in files.items():
        path = src / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(body, encoding="utf-8")
    return src


_EXPLAINED = """
import asyncio
import os
import shutil
import sys
from pathlib import Path


def discover_muse_bin(name):
    return shutil.which(name)


class MuseServeChild:
    @staticmethod
    async def spawn(command, args):
        owns_group = sys.platform != "win32"
        return await asyncio.create_subprocess_exec(
            command,
            *args,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            start_new_session=owns_group,
        )


class ChildStdioTransport:
    def _signal(self, sig):
        if sys.platform != "win32":
            os.killpg(self.child.pid, sig)
            return
        self.child.send_signal(sig)


def transcript_dirs(corpus_root: Path):
    return [e for e in corpus_root.iterdir() if (e / "transcript.ndjson").is_file()]


def load_transcript(scenario_dir: Path):
    path = scenario_dir / "transcript.ndjson"
    return path.read_text()
"""


def test_moving_the_explained_code_changes_nothing(tmp_path: Path) -> None:
    # The same symbols under completely different module paths stay clean,
    # because the disposition keys judgment by symbol rather than by file.
    src = _write_tree(tmp_path, {"other_name/deeper/moved.py": _EXPLAINED})
    assert _boundary_findings(src) == []


def test_an_explanation_whose_touch_is_gone_reds_nothing(tmp_path: Path) -> None:
    # One direction only: a tree that explains touches it no longer makes
    # is not a boundary regression, so no stale entry can fail a deletion.
    src = _write_tree(tmp_path, {"muse_code/pure.py": "def add(a, b):\n    return a + b\n"})
    assert _boundary_findings(src) == []


def test_private_store_and_second_process_mutants_all_fail(tmp_path: Path) -> None:
    src = _write_tree(
        tmp_path,
        {
            "muse_code/__init__.py": "",
            "muse_code/spawn.py": "import os\n",
            "muse_code/peek.py": (
                "import os\n"
                "from pathlib import Path\n"
                "from .spawn import os as borrowed\n\n\n"
                "def settings():\n"
                "    return open(os.path.expanduser('~/.example/settings.json')).read()\n\n\n"
                "def store():\n"
                "    return (Path.home() / '.example' / 'private.db').read_bytes()\n\n\n"
                "def environment():\n"
                "    return borrowed.environ['HOME']\n"
            ),
            "muse_code/elsewhere.py": (
                "import asyncio\n"
                "import socket\n"
                "import subprocess\n\n\n"
                "async def other_process(command):\n"
                "    return await asyncio.create_subprocess_exec(command)\n\n\n"
                "async def network(host, port):\n"
                "    return await asyncio.open_connection(host, port)\n\n\n"
                "def dynamic(name):\n"
                "    return __import__(name)\n"
            ),
        },
    )
    findings = "\n".join(_boundary_findings(src))
    for expected in (
        "open",
        "os.path",
        "pathlib.Path.home",
        "read_bytes",
        "os.environ",
        "unclassified module 'socket'",
        "unclassified module 'subprocess'",
        "other_process reaches asyncio.create_subprocess_exec",
        "asyncio.open_connection",
        "__import__",
    ):
        assert expected in findings, f"the guard missed {expected}:\n{findings}"


def test_an_explained_reader_still_has_to_read_the_callers_path(tmp_path: Path) -> None:
    # The symbol alone is not a blank cheque. Reaching above the directory
    # the caller named fails even inside the explained transcript reader.
    src = _write_tree(
        tmp_path,
        {
            "muse_code/replay.py": (
                "def load_transcript(scenario_dir):\n"
                "    return (scenario_dir / '..' / 'private.db').read_text()\n"
            )
        },
    )
    findings = _boundary_findings(src)
    assert any("does not trace back" in finding for finding in findings), findings


def test_the_spawn_has_to_pipe_every_stream(tmp_path: Path) -> None:
    src = _write_tree(
        tmp_path,
        {
            "muse_code/spawn.py": (
                "import asyncio\n\n\n"
                "class MuseServeChild:\n"
                "    @staticmethod\n"
                "    async def spawn(command):\n"
                "        return await asyncio.create_subprocess_exec(\n"
                "            command,\n"
                "            stdin=asyncio.subprocess.PIPE,\n"
                "            stdout=asyncio.subprocess.PIPE,\n"
                "        )\n"
            )
        },
    )
    findings = _boundary_findings(src)
    assert any("does not pipe stderr" in finding for finding in findings), findings


def test_a_second_definition_cannot_borrow_an_explanation(tmp_path: Path) -> None:
    src = _write_tree(
        tmp_path,
        {
            "muse_code/replay.py": _EXPLAINED,
            "muse_code/borrowed.py": (
                "import asyncio\n\n\n"
                "class MuseServeChild:\n"
                "    @staticmethod\n"
                "    async def spawn(command):\n"
                "        return await asyncio.create_subprocess_exec(\n"
                "            command,\n"
                "            stdin=asyncio.subprocess.PIPE,\n"
                "            stdout=asyncio.subprocess.PIPE,\n"
                "            stderr=asyncio.subprocess.PIPE,\n"
                "        )\n"
            ),
        },
    )
    findings = _boundary_findings(src)
    assert any("defined more than once" in finding for finding in findings), findings
