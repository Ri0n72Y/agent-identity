"""Start the upstream services or verify the probe, using Python 3.12+."""
import argparse
import getpass
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import uuid4

MCPO_VERSION = "0.0.22"
FILESYSTEM_VERSION = "2.4.2"
PORT = 8000
BASE = Path(os.environ.get("LOCALAPPDATA", str(Path.home() / ".local" / "share"))) / "Amadeus" / "LocalConnector"
WORKSPACE = BASE / "probe"
RUNTIME = BASE / "runtime"
TOOLS = {
    "list_allowed_directories", "list_directory", "read_text_file",
    "write_file", "append_file", "edit_file", "create_directory",
    "search_files", "get_file_info",
}
DISABLED = [
    "read_file", "read_media_file", "read_multiple_files",
    "list_directory_with_sizes", "directory_tree", "move_file", "copy_file",
]


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def secret(name):
    value = os.environ.get(name) or getpass.getpass(name + ": ")
    require(bool(value) and value == value.strip(), f"Invalid {name}")
    return value


def api_key():
    key = secret("MCPO_API_KEY")
    require(len(key) >= 32, "Use an independent random API key (at least 32 characters).")
    return key


def executable(name):
    path = shutil.which(name)
    require(path, f"Missing executable: {name}")
    return path


def prepare_workspace():
    WORKSPACE.mkdir(parents=True, exist_ok=True)
    # A dedicated disposable directory only. This is a preflight, not an OS sandbox.
    for path in [WORKSPACE, *WORKSPACE.parents]:
        require(not path.is_symlink() and not path.is_junction(),
                f"Do not use a linked probe directory: {path}")
    for path in WORKSPACE.rglob("*"):
        require(path.name.casefold() != ".git", "Do not put a Git repository in the probe.")
        require(not path.is_symlink() and not path.is_junction(), f"Remove link: {path}")
        if path.is_file():
            require(path.stat().st_nlink == 1, f"Remove hard-linked file: {path}")
    return WORKSPACE.resolve()


def start():
    root = prepare_workspace()
    node = executable("node")
    uvx = executable("uvx")
    version = subprocess.check_output([node, "--version"], text=True).strip()
    require(int(version.lstrip("v").split(".")[0]) >= 24, "Node.js 24+ is required.")
    package = RUNTIME / "node_modules" / "@modelcontextprotocol" / "server-filesystem"
    manifest = package / "package.json"
    require(manifest.is_file(), "Install the pinned Filesystem package as described in README.md.")
    require(json.loads(manifest.read_text(encoding="utf-8"))["version"] == FILESYSTEM_VERSION,
            f"Expected Filesystem {FILESYSTEM_VERSION}. See README.md.")
    entry = package / "dist" / "index.js"
    require(entry.is_file(), "Filesystem package entry point is missing.")
    key = api_key()
    config = {
        "mcpServers": {
            "filesystem": {
                "command": node,
                "args": [str(entry), "--confine-roots", str(root)],
                "cwd": str(root),
                "disabledTools": DISABLED,
            }
        }
    }
    # No credentials in the config or process arguments.
    env = {**os.environ, "MCPO_API_KEY": key}
    with tempfile.TemporaryDirectory(prefix="mcpo-", dir=RUNTIME) as tmp:
        config_path = Path(tmp) / "config.json"
        config_path.write_text(json.dumps(config), encoding="utf-8")
        print(f"Probe directory: {root}", flush=True)
        print(f"Local schema: http://127.0.0.1:{PORT}/filesystem/openapi.json", flush=True)
        subprocess.run([
            uvx, f"mcpo=={MCPO_VERSION}", "--host", "127.0.0.1",
            "--port", str(PORT), "--strict-auth", "--config", str(config_path),
        ], env=env, check=True)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def request(base, route, headers, body=None):
    data = None if body is None else json.dumps(body).encode("utf-8")
    req = Request(base + route, data=data, headers={
        **headers, "Accept": "application/json", "Content-Type": "application/json",
    })
    try:
        with build_opener(NoRedirect()).open(req, timeout=30) as response:
            return response.status, json.loads(response.read())
    except HTTPError as error:
        with error:
            # Don't print upstream error bodies or headers (they may contain private data).
            return error.code, None


def check(remote):
    root = prepare_workspace()
    local = f"http://127.0.0.1:{PORT}"
    base = remote or local
    cf = {}
    if remote:
        parsed = urlsplit(remote)
        require(parsed.scheme == "https" and parsed.hostname and
                not parsed.username and not parsed.password and
                parsed.path in ("", "/") and not parsed.query and not parsed.fragment,
                "Remote URL must be an HTTPS origin, without path, credentials or query.")
        base = remote.rstrip("/")
        cf = {
            "CF-Access-Client-Id": secret("CF_ACCESS_CLIENT_ID"),
            "CF-Access-Client-Secret": secret("CF_ACCESS_CLIENT_SECRET"),
        }
    headers = {**cf, "Authorization": "Bearer " + api_key()}
    schema_route = "/filesystem/openapi.json"

    def denied(route, auth, body=None):
        status, _ = request(base, route, auth, body)
        require(status in (401, 403, 302, 303, 307, 308),
                f"Expected authentication rejection at {route}, got {status}")

    denied(schema_route, {})
    denied("/filesystem/list_allowed_directories", {}, {})
    # With a valid Cloudflare service token but without the mcpo key.
    denied(schema_route, cf)
    denied("/filesystem/list_allowed_directories", cf, {})
    if remote:
        # Verify that a valid mcpo key alone is insufficient at Cloudflare.
        denied(schema_route, {"Authorization": headers["Authorization"]})
    status, schema = request(base, schema_route, headers)
    require(status == 200, f"Schema failed: HTTP {status}")
    actual = {name.lstrip("/") for name, methods in schema["paths"].items() if "post" in methods}
    require(actual == TOOLS, f"Unexpected tool surface: {sorted(actual ^ TOOLS)}")
    print("PASS: authentication and exact tool surface")

    def call(tool, **body):
        status, result = request(base, "/filesystem/" + tool, headers, body)
        require(status == 200, f"{tool} failed: HTTP {status}")
        return result

    run_id = uuid4().hex
    folder = root / ("check-" + run_id)
    file = folder / "note.md"
    first = "local-connector-probe " + run_id
    second = "updated-probe " + run_id
    call("list_allowed_directories")
    call("create_directory", path=str(folder))
    call("write_file", path=str(file), content=first)
    require(file.read_text(encoding="utf-8") == first, "Disk write differs.")
    require(call("read_text_file", path=str(file)) == first, "API read differs.")
    call("append_file", path=str(file), content="\nappend")
    require(file.read_text(encoding="utf-8") == first + "\nappend", "Disk append differs.")
    call("edit_file", path=str(file), edits=[{"oldText": first, "newText": second}])
    require(file.read_text(encoding="utf-8").splitlines() == [second, "append"],
            "Disk edit differs.")
    require("note.md" in str(call("list_directory", path=str(folder))), "List failed.")
    require("note.md" in str(call("search_files", path=str(folder), pattern="note.md")), "Search failed.")
    call("get_file_info", path=str(file))
    # Verify that the API observes an independent local change.
    file.write_text(first + " local", encoding="utf-8")
    require(call("read_text_file", path=str(file)) == first + " local", "Local change not visible.")
    print(f"PASS: real disk round-trip, append, edit and search: {file}")

    # An innocuous file outside the permitted directory, never a real private file.
    with tempfile.TemporaryDirectory(prefix="outside-", dir=BASE) as tmp:
        outside = Path(tmp) / "sentinel.txt"
        outside.write_text("unchanged", encoding="utf-8")
        for tool, body in [
            ("read_text_file", {"path": str(outside)}),
            ("write_file", {"path": str(outside), "content": "must-not-write"}),
        ]:
            status, _ = request(base, "/filesystem/" + tool, headers, body)
            require(400 <= status < 600, f"Outside path was not rejected: {tool}")
        require(outside.read_text(encoding="utf-8") == "unchanged", "Outside file was modified.")
    print("PASS: outside-path read and write rejected")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    sub.add_parser("start")
    verify = sub.add_parser("check")
    verify.add_argument("--remote", metavar="HTTPS_ORIGIN", help="Also verify Cloudflare authentication.")
    args = parser.parse_args()
    if args.action == "start":
        start()
    else:
        check(args.remote)


if __name__ == "__main__":
    main()
