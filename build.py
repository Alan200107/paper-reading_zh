"""Create the editable, offline index.html using only Python's standard library."""
from argparse import ArgumentParser
from hashlib import sha256
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent
INDEX = ROOT / "index.html"
STYLES = ("style", "viewers", "study", "workflow", "layout", "source-tools", "modal")
SCRIPTS = ("core", "home", "sources", "chat", "models", "viewers", "reading",
           "study", "studio", "workflow", "compose", "archive", "layout", "start")
STAMP = re.compile(r"\n<!-- build-sha256: ([a-f0-9]{64}) -->\n?\Z")


def read(filename):
    return (ROOT / filename).read_text(encoding="utf-8").strip()


def tag(code, attrs=""):
    escaped = re.sub(r"</script", r"<\\/script", code, flags=re.I)
    return "<script" + attrs + ">\n" + escaped + "\n</script>"


def section(filename):
    return f"/* ===== {filename} ===== */\n{read(filename)}"


def checksum(s):
    return sha256(s.encode("utf-8")).hexdigest()


def compose():
    # Keep the parts people edit first. The browser fires DOMContentLoaded after
    # the embedded libraries and the module-based PDF renderer have initialized.
    css = "\n\n".join(section(f"src/{name}.css") for name in STYLES)
    app = "\n\n".join(section(f"src/{name}.js") for name in SCRIPTS)
    scripts = [tag(section("src/import.js")), tag(section("src/retrieval.js")),
               tag("document.addEventListener('DOMContentLoaded', () => {\n"
                   "'use strict';\n" + app + "\n}, {once:true});")]
    licenses = "\n".join(p.name+"\n"+read(p) for p in sorted((ROOT/"vendor").glob("*.LICENSE")))
    icons = json.dumps(json.loads(read("vendor/icons.json")), ensure_ascii=False,
                       separators=(",", ":")).replace("<", r"\u003c")
    deps = [
        tag(licenses, ' type="text/plain" id="licenses"'),
        tag(icons, ' type="application/json" id="icons"'),
        tag(read("vendor/pdf.min.mjs"), ' type="module"'),
        tag(read("vendor/pdf.worker.min.mjs"), ' type="text/plain" id="pdf-worker"'),
    ]
    for filename in ("pdf.cmaps.js", "marked.umd.js", "purify.min.js", "katex.min.js"):
        deps.append(tag(read("vendor/"+filename)))
    html = (read("src/shell.html")
            .replace("/*APP*/", "\n"+css+"\n")
            .replace("<!--scripts-->", "\n\n".join(scripts))
            .replace("/*MATH*/", read("vendor/katex.css"))
            .replace("<!--vendor-->", "\n".join(deps)))
    return html + f"\n<!-- build-sha256: {checksum(html)} -->\n"


def main():
    parser = ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--check", action="store_true", help="Compare HTML to sources without writing.")
    modes.add_argument("--force", action="store_true", help="Replace manual edits with the built HTML.")
    options = parser.parse_args()
    current = INDEX.read_text(encoding="utf-8") if INDEX.exists() else None
    result = compose()
    if current == result:
        print("index.html 与源码一致")
        return
    if options.check:
        raise SystemExit("index.html 与源码不一致，未修改任何文件。")
    if current is not None and not options.force:
        stamp = STAMP.search(current)
        if not stamp or checksum(current[:stamp.start()]) != stamp[1]:
            raise SystemExit("检测到直接编辑过的 index.html，已保留。请先备份或同步改动到 src/。")
    INDEX.write_text(result, encoding="utf-8")
    print("index.html", len(result.encode("utf-8")), "bytes")


if __name__ == "__main__":
    main()
