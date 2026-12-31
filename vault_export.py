"""Local-only Obsidian export. All client paths are relative to registered vaults."""
from contextlib import contextmanager
from datetime import date
import fcntl
from hashlib import sha256
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import stat
import sys
import unicodedata
from urllib.parse import parse_qsl, quote, urlencode, urlsplit, urlunsplit

REGISTRY = Path.home() / "Library/Application Support/obsidian/obsidian.json"
if sys.platform.startswith("linux"):
    REGISTRY = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home()/".config") / "obsidian/obsidian.json"
DEFAULT = Path.home() / "Library/Mobile Documents/iCloud~md~obsidian/Documents/LLM"
LAYOUT = {
    "paper": "03 论文导读", "article": "04 文章导读", "repo": "05 仓库导读",
    "conversation": "10 ChatGPT 对话", "series": "02 系列笔记",
}
AREAS = {"Architecture", "Training", "Inference", "Alignment", "Applications", "Theory"}
DIRECTORY = os.O_RDONLY | os.O_NOFOLLOW | os.O_DIRECTORY
SECRET = secrets.token_bytes(32)
PREFIX = "%% chatgpt-notebook:"
GUIDE = "%% llm-notes:guide:start %%"
END = "%% llm-notes:guide:end %%"
MAX_NOTE = 8 * 1024 * 1024


class Invalid(ValueError):
    pass


def dump(obj):
    return json.dumps(obj, ensure_ascii=False, sort_keys=True)


def digest(value):
    return sha256(value.encode("utf-8")).hexdigest()


def norm(value):
    return " ".join(unicodedata.normalize("NFKC", value).casefold().split())


def registered():
    records = json.loads(REGISTRY.read_text("utf-8")).get("vaults", {}) if REGISTRY.is_file() else {}
    found = {}
    for key, record in records.items():
        if not isinstance(record, dict) or not isinstance(record.get("path"), str):
            continue
        root = Path(record["path"])
        if not root.is_absolute() or root.is_symlink():
            continue
        config = root / ".obsidian"
        if not config.is_symlink() and config.is_dir():
            found[key] = root.resolve(strict=True)
    if (not any(p.name == "LLM" for p in found.values()) and not DEFAULT.is_symlink()
            and all((DEFAULT/d).is_dir() and not (DEFAULT/d).is_symlink()
                    for d in (".obsidian", "90_Templates", "03_Reading_Notes", "02_Series_Notes"))):
        found["default-llm"] = DEFAULT.resolve(strict=True)
    return found


@contextmanager
def directory(base, parts, create=False):
    """Hold directory descriptors, never resolve a client path through a symlink."""
    fd = os.dup(base)
    try:
        for name in parts:
            if create:
                try:
                    os.mkdir(name, 0o700, dir_fd=fd)
                except FileExistsError:
                    pass
            child = os.open(name, DIRECTORY, dir_fd=fd)
            os.close(fd)
            fd = child
        yield fd
    finally:
        os.close(fd)


def read_file(fd, name, header=False):
    item = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd)
    with os.fdopen(item, "rb") as stream:
        info = os.fstat(item)
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            raise Invalid("目标不是独立的普通笔记文件。")
        if not header and info.st_size > MAX_NOTE:
            raise Invalid("已有笔记过大，请在 Obsidian 中手动核对。")
        if header:
            return stream.read(98304).decode("utf-8-sig", "replace")
        return stream.read(MAX_NOTE + 1).decode("utf-8")


def walk(fd, parent=()):
    """Read only the header of Markdown files during source matching."""
    if len(parent) > 64:
        raise Invalid("笔记目录层级过深，请检查笔记库。")
    with os.scandir(fd) as entries:
        for entry in entries:
            name = entry.name
            if name.startswith(".") or name in ("90_Templates", "node_modules"):
                continue
            if entry.is_dir(follow_symlinks=False):
                with directory(fd, [name]) as child:
                    yield from walk(child, parent + (name,))
            elif name.lower().endswith(".md") and entry.is_file(follow_symlinks=False):
                if entry.stat(follow_symlinks=False).st_nlink == 1:
                    yield parent + (name,), fd


def line(value, limit=500, optional=False):
    if (not isinstance(value, str) or len(value) > limit or (not optional and not value.strip())
            or re.search(r"[\x00-\x1f\x7f]", value)):
        raise Invalid("请检查标题、关键词和来源，填写有效的单行文字。")
    return value.strip()


def target(data):
    folder = line(data.get("folder"), 800, optional=True)
    parts = tuple(folder.rstrip("/").split("/")) if folder else ()
    if len(parts) > 16:
        raise Invalid("文件夹层级过深。")
    for part in parts:
        n = norm(part)
        if (not n or n.startswith((".", "~")) or n in ("90_templates", "node_modules")
                or re.search(r'[\\/:*?"<>|#^\[\]]', n) or len(part.encode()) > 230):
            raise Invalid("请填写库内相对文件夹，不能使用绝对路径、隐藏目录或模板目录。")
    title = line(data.get("title"))
    if re.search(r"^(?:[a-zA-Z]:|[/\\]|~[/\\])|(?:^|[/\\])\.\.(?:$|[/\\])", title):
        raise Invalid("请填写笔记标题，不要填写文件路径。")
    name = re.sub(r'[\\/:*?"<>|#^\[\]]+', " ", title)
    name = " ".join(name.split()).strip(". ")
    name = re.sub(r"\.md$", "", name, flags=re.I).rstrip(". ")
    name = name.encode()[:210].decode("utf-8", "ignore").rstrip(". ")
    if not name:
        raise Invalid("请填写有效的笔记标题。")
    return parts + (name + ".md",), title


def clean_url(url):
    if not url:
        return ""
    u = urlsplit(url)
    if (u.scheme not in ("http", "https") or not u.hostname or u.username is not None
            or re.search(r'[\s<>"\\]', url) or u.port == 0):
        raise Invalid("来源网址只支持不含登录信息的 HTTP 或 HTTPS 链接。")
    pairs = []
    for k, v in parse_qsl(u.query, keep_blank_values=True):
        key = k.lower()
        if key in {"key","api_key","access_token","id_token","token","signature","auth",
                   "session","code","x-goog-signature","x-amz-signature"}:
            raise Invalid("请移除来源链接中的临时授权参数。")
        if key not in {"fbclid", "gclid", "authuser"} and not key.startswith("utm_"):
            pairs.append((k,v))
    return urlunsplit((u.scheme, u.netloc.lower(), u.path, urlencode(pairs), u.fragment))


def identity(url):
    raw = url.strip().strip("<>`")
    link = re.fullmatch(r"\[[^]]*\]\((.+)\)", raw)
    if link:
        raw = link[1].strip("<>")
    try:
        u = urlsplit(raw)
    except ValueError:
        return ""
    host = (u.hostname or "").lower().removeprefix("www.")
    path = u.path.rstrip("/")
    if host in ("arxiv.org","export.arxiv.org") or u.scheme == "arxiv":
        aid = re.sub(r"^/(abs|pdf|html)/", "", path, flags=re.I)
        return "arxiv:" + re.sub(r"(?:v\d+)?(?:\.pdf)?$", "", aid, flags=re.I).lower()
    if host in ("doi.org","dx.doi.org") or u.scheme == "doi" or re.match(r"^10\.\d+/",raw):
        return "doi:" + path.strip("/").lower()
    if host == "aclanthology.org":
        return "acl:" + path.strip("/").lower().removesuffix(".pdf")
    if host in ("notebook.google.com","notebooklm.google.com") and "/notebook/" in path:
        return "notebook:" + path.split("/")[-1]
    if host in ("chatgpt.com", "chat.openai.com") and re.fullmatch(r"/share/[\w-]+",path):
        return "share:" + path.split("/")[-1].lower()
    if host == "github.com" and len(path.strip("/").split("/")) == 2:
        path = path.lower().removesuffix(".git")
    pairs = [(k,v) for k,v in parse_qsl(u.query,keep_blank_values=True)
             if k.lower() not in {"fbclid","gclid","authuser"} and not k.lower().startswith("utm_")]
    return dump([u.netloc.lower(),path,sorted(pairs),u.fragment if u.fragment.startswith(("/", "!/")) else ""])


def parse(data, llm):
    path, title = target(data)
    kind, body = data.get("kind"), data.get("body")
    personal = data.get("personal", "")
    if (kind not in LAYOUT or not all(isinstance(v,str) and "\x00" not in v for v in (body,personal))
            or not (body.strip() or personal.strip())):
        raise Invalid("请选择笔记类型并填写正文。")
    if re.search(r"%%\s*(?:chatgpt-notebook|web-to-obsidian|llm-notes|notebook-entry):|<%|\{\{(?:title|date:)|```(?:dataviewjs|js-engine)", dump(data), re.I):
        raise Invalid("请去除正文中的归档标记或可执行模板。")
    keys, sources = data.get("keywords"), data.get("sources")
    if not isinstance(keys,list) or len(keys)>100 or not isinstance(sources,list) or len(sources)>100:
        raise Invalid("关键词和来源数量不能超过 100。")
    keys = list(dict.fromkeys(line(k,120) for k in keys))
    rows, refs = [], set()
    for s in sources:
        if not isinstance(s,dict):
            raise Invalid("来源格式不正确。")
        label = line(s.get("title"))
        url = clean_url(line(s.get("url", ""), 8192, True))
        ref = identity(url) if url else "local:" + (line(s.get("id",""),200,True) or norm(label))
        if ref not in refs:
            rows.append((label, url))
            refs.add(ref)
    if llm and kind == "conversation" and (len(refs)!=1 or not next(iter(refs)).startswith("share:")):
        raise Invalid("对话模板仅用于 ChatGPT 分享链接。本机问答请选文章或系列笔记。")
    sid = digest(dump(sorted(refs) or ["note:" + norm("/".join(path))]))
    return dict(path=path, title=title, kind=kind, keys=keys, sources=rows,
                source=rows[0][1] if len(rows)==1 else "", sid=sid,
                scope=line(data.get("scope",""), 2000, True),
                personal=personal.replace("\r\n","\n").replace("\r","\n").strip(),
                body=body.replace("\r\n","\n").replace("\r","\n").strip())


def front_source(text):
    front, sep, _ = text.lstrip("\ufeff").replace("\r\n","\n").partition("\n---\n")
    if not sep or not front.startswith("---\n"):
        return ""
    m = re.search(r"(?m)^source:[ \t]*(.*)$",front)
    if not m:
        return ""
    try:
        value = json.loads(m[1])
        return value if isinstance(value,str) else ""
    except ValueError:
        return m[1].strip().strip("'\"")


def matches(root, note, llm):
    same, collision, topics = [], [], {}
    for path, fd in walk(root):
        if llm and len(path)>=3 and path[0]=="01_Topics" and path[-2] in AREAS:
            topics.setdefault(norm(path[-1][:-3]), []).append("/".join(path)[:-3])
        if norm(path[-1]) == norm(note["path"][-1]) and path[:-1] == note["path"][:-1]:
            collision.append(path)
        text = read_file(fd,path[-1],header=True)
        src = front_source(text)
        if ((src and note["source"] and identity(src)==identity(note["source"]))
                or PREFIX + "start " + note["sid"] + " " in text):
            same.append(path)
    links = []
    for word in note["keys"]:
        for term in [word] + re.split(r"[（()）]", word):
            paths = topics.get(norm(term),[])
            if len(paths)==1 and not re.search(r"[\[\]#|^\r\n]", paths[0]):
                links.append("[["+paths[0]+"|"+paths[0].split("/")[-1]+"]]")
                break
    return same, collision, list(dict.fromkeys(links))


def managed(note, links):
    rows = ["- **原始来源**　" + title + ("　<"+url+">" if url else "")
            for title,url in note["sources"]]
    if note["scope"]:
        rows.append("- **实际阅读范围**　" + note["scope"])
    if note["keys"]:
        rows.append("- **关键词**　" + "、".join(note["keys"]))
    rows += ["",note["body"]]
    if links:
        rows += ["","相关主题　"+" · ".join(links)]
    content = "\n".join(rows).strip()
    keys = "keywords: " + dump(note["keys"])
    return (PREFIX+"start "+note["sid"]+" "+digest(content)+" "+digest(keys)+" %%\n"
            +content+"\n"+PREFIX+"end "+note["sid"]+" %%")


def render(root, note, block, llm):
    kind, title = note["kind"], note["title"]
    today = date.today().isoformat()
    properties = "source: " + dump(note["source"]) + "\nkeywords: " + dump(note["keys"])
    if not llm:
        return (f"---\ntype: {kind}\ncreated: {today}\n{properties}\n---\n\n# {title}\n\n"
                +block+"\n\n## 我的理解与疑问\n")
    with directory(root, ["90_Templates"]) as fd:
        template = read_file(fd, LAYOUT[kind]+".md").replace("\r\n","\n")
    template = template.replace("{{date:YYYY-MM-DD}}",today).replace("{{title}}",title)
    if kind == "series":
        before, sep, after = template.partition("\n## 主线问题")
        if sep and "## 下一步" in after and "\ntags: []\n" in before:
            before = before.replace("\ntags: []\n","\ntags: []\n"+properties+"\n",1)
            return before.rstrip()+"\n\n"+block+"\n\n## 我的理解与疑问\n\n"+after[after.rindex("## 下一步"):]
    elif (template.count(GUIDE)==template.count(END)==1 and template.index(GUIDE)<template.index(END)
          and '\nsource: ""\nkeywords: []\n' in template and "\nstatus: 待读\n" in template):
        template = template.replace("\nstatus: 待读\n","\nstatus: 已导读\n",1)
        template = template.replace('\nsource: ""\nkeywords: []\n',"\n"+properties+"\n",1)
        return template.split(GUIDE)[0]+GUIDE+"\n"+block+"\n"+END+template.split(END)[1]
    raise Invalid("LLM 库的归档模板发生变化，请检查模板后重试。")


def revise(old, note, block):
    sid = note["sid"]
    start, end = PREFIX+"start "+sid+" ", PREFIX+"end "+sid+" %%"
    if old.count(PREFIX)!=2 or start not in old or end not in old:
        return None
    pre, _, middle = old.partition(start)
    raw, _, post = middle.partition(end)
    match = re.fullmatch(r"([0-9a-f]{64}) ([0-9a-f]{64}) %%\n(.*)\n", raw, re.S)
    if not match or digest(match[3])!=match[1]:
        return None
    head, sep, title = pre.partition("\n---\n")
    keys = re.search(r"(?m)^keywords: .*$",head)
    if (not sep or not keys or digest(keys[0])!=match[2]
            or "\ntype: "+note["kind"]+"\n" not in head+"\n"
            or front_source(old)!=note["source"]):
        return None
    head = head[:keys.start()] + "keywords: " + dump(note["keys"]) + head[keys.end():]
    return head+sep+title+block+post


def insert_personal(text, note):
    """Append a distinct snapshot outside the replaceable guide. Never edit earlier entries."""
    personal = note["personal"]
    if not personal:
        return text, ""
    marker = "%% notebook-entry:" + digest(personal) + " %%"
    if marker in text:
        return text, ""
    addition = marker + "\n" + re.sub(r"(?m)^(#{1,5}) ",r"#\1 ",personal)
    boundary = PREFIX+"end "+note["sid"]+" %%"
    if END in text:
        boundary = END
    start = text.index(boundary)+len(boundary)
    anchor = "\n## 我的理解与疑问\n"
    where = text.find(anchor,start)
    if where < 0:
        return text.rstrip()+"\n\n## 我的理解与疑问\n\n"+addition+"\n", addition
    pos = where+len(anchor)
    return text[:pos]+"\n"+addition+"\n\n"+text[pos:], addition


def commit(fd, name, text, old):
    # Exclusive creation. Updates replace only the reviewed and verified version.
    if len(text.encode("utf-8")) > MAX_NOTE:
        raise Invalid("合并后的笔记超过 8 MB，请精简正文后重试。")
    temp = name if old is None else ".notebook-"+secrets.token_hex(16)+".md"
    handle = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=fd)
    try:
        with os.fdopen(handle,"wb") as out:
            if old is not None:
                prior = os.stat(name,dir_fd=fd,follow_symlinks=False)
                os.fchmod(out.fileno(), prior.st_mode & 0o777)
            out.write(text.encode("utf-8"))
            out.flush()
            os.fsync(out.fileno())
        if old is not None:
            if read_file(fd,name)!=old:
                raise Invalid("笔记刚刚发生变化，请重新预览。")
            os.replace(temp, name, src_dir_fd=fd, dst_dir_fd=fd)
    finally:
        if old is not None:
            try:
                os.unlink(temp,dir_fd=fd)
            except FileNotFoundError:
                pass
    if read_file(fd,name)!=text:
        raise Invalid("写入后回读不一致，请先在 Obsidian 中核对。")


def export(fd, key, root, data):
    llm = root.name == "LLM" and (root / "90_Templates").is_dir()
    note = parse(data,llm)
    write = data.get("action") == "write"
    same, collision, links = matches(fd,note,llm)
    target_path = note["path"]
    path = (same or collision or [target_path])[0]
    relative = "/".join(path)
    vault = root.name if key == "default-llm" else key
    uri = "obsidian://open?" + urlencode({"vault":vault,"file":relative},quote_via=quote)
    result = dict(path=relative,uri=uri,canUpdate=False,markdown="",revision="",status="conflict")
    block = managed(note,links)
    old = None
    if len(same)>1 or (collision and collision!=[path]) or path[:-1]!=target_path[:-1]:
        return 200,result
    try:
        with directory(fd,path[:-1]) as folder:
            try:
                old = read_file(folder,path[-1])
            except FileNotFoundError:
                pass
    except FileNotFoundError:
        pass
    if old is None:
        if same or collision:
            return 409,dict(error="笔记已移动，请重新预览。")
        text = render(fd,note,block,llm)
        text, _ = insert_personal(text, note)
        result.update(status="new",markdown=text)
    else:
        if not same and PREFIX+"start "+note["sid"]+" " not in old:
            return 200,result
        text = revise(old,note,block)
        if text is None:
            result["status"]="protected"
            return 200,result
        # Return only the incoming block, never the user's private sections.
        if not note["body"]:
            text = old
            block = ""
        text, addition = insert_personal(text, note)
        result.update(status="unchanged" if text==old else "conflict",
                      markdown="\n\n".join(v for v in (block, addition) if v),canUpdate=text!=old)
    payload = [str(root),key,relative,note,digest(text),digest(old) if old is not None else None]
    revision = hmac.new(SECRET,dump(payload).encode(),"sha256").hexdigest()
    result["revision"] = revision
    if write:
        if not hmac.compare_digest(revision,data["revision"]):
            return 409,dict(error="预览已过期或内容有变化。请重新预览并核对。")
        if text==old or (old is not None and data.get("update") is not True):
            return 200,result
        with directory(fd,path[:-1],create=old is None) as folder:
            commit(folder,path[-1],text,old)
        result.update(status="created" if old is None else "updated",canUpdate=False)
    return 200,result


def handle(endpoint,data):
    try:
        vaults = registered()
        if endpoint=="/api/vaults":
            items = [dict(id=k,name=p.name,llm=p.name=="LLM") for k,p in vaults.items()]
            items.sort(key=lambda v:not v["llm"])
            return 200,dict(vaults=items,defaultId=items[0]["id"] if items else "")
        key = data.get("vaultId")
        if key not in vaults:
            raise Invalid("找不到已登记的笔记库，请先在 Obsidian 中打开该库。")
        if data.get("action") not in ("preview","write"):
            raise Invalid("请选择预览或写入。")
        if data["action"]=="write" and not re.fullmatch(r"[a-f0-9]{64}",data.get("revision") or ""):
            raise Invalid("请先预览笔记，再确认写入。")
        root = vaults[key]
        fd = os.open(root,DIRECTORY)
        try:
            fcntl.flock(fd,fcntl.LOCK_EX if data["action"]=="write" else fcntl.LOCK_SH)
            return export(fd,key,root,data)
        finally:
            os.close(fd)
    except Invalid as exc:
        return 400,dict(error=str(exc))
    except FileExistsError:
        return 409,dict(error="目标已被创建，请重新预览。")
    except (OSError,ValueError,TypeError,AttributeError,RecursionError):
        return 400,dict(error="无法安全访问笔记库，请检查目录、模板、符号链接和本机读写权限。")
