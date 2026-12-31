"""Exercise /api/obsidian on isolated temporary fixtures only."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import server

v = server.vault_export


class VaultTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        self.vault = self.root / "Notes"
        self.llm = self.root / "LLM"
        for root in (self.vault, self.llm):
            (root / ".obsidian").mkdir(parents=True)
        for folder in ("90_Templates","03_Reading_Notes","02_Series_Notes","01_Topics/Theory"):
            (self.llm / folder).mkdir(parents=True)
        for kind, template in v.LAYOUT.items():
            text = ("---\ntype: "+kind+"\nstatus: 待读\ncreated: \"{{date:YYYY-MM-DD}}\"\ntags: []\n")
            if kind == "series":
                text += "---\n\n# {{title}}\n\n## 主线问题\n\n## 下一步\n- [ ] \n[[系列索引]]\n"
            else:
                text += ('source: ""\nkeywords: []\n---\n\n# {{title}}\n\n'+v.GUIDE+'\n…\n'
                         +v.END+'\n\n## 我的理解与疑问\n\n[[阅读索引]]\n')
            (self.llm / "90_Templates" / (template+".md")).write_text(text)
        self.registry = self.root / "obsidian.json"
        records = {"a":{"path":str(self.vault)},"b":{"path":str(self.llm)}}
        self.registry.write_text(json.dumps({"vaults":records}))
        patches = patch.multiple(v,REGISTRY=self.registry,DEFAULT=self.llm)
        patches.start()
        self.addCleanup(patches.stop)
        self.data = dict(action="preview",vaultId="a",folder="阅读/项目",title="新文档",kind="paper",
                         sources=[dict(id="src",title="标题",url="https://arxiv.org/pdf/1706.03762v4.pdf")],
                         scope="第 1 页",keywords=["注意力"],body="原始导读")

    def call(self, **changes):
        return v.handle("/api/obsidian", {**self.data,**changes})

    def preview(self, **changes):
        code,result = self.call(**changes)
        self.assertEqual(code,200,result)
        return result

    def create(self, **changes):
        result = self.preview(**changes)
        self.assertEqual(result["status"], "new",result)
        root = self.llm if changes.get("vaultId",self.data["vaultId"])=="b" else self.vault
        path = root / result["path"]
        self.assertFalse(path.exists())
        done = self.preview(action="write",revision=result["revision"],**changes)
        self.assertEqual(done["status"],"created")
        self.assertEqual(path.read_text(), result["markdown"])
        return path

    def test_list_and_fallback(self):
        _, info = v.handle("/api/vaults",{})
        self.assertEqual(info["defaultId"],"b")
        self.assertNotIn(str(self.root),str(info))
        self.registry.unlink()
        self.assertEqual(v.handle("/api/vaults",{})[1]["defaultId"],"default-llm")

    def test_preview_write_dedupe(self):
        self.assertEqual(self.call(action="write")[0],400)
        first = self.preview()
        self.assertEqual(self.call(action="write",revision=first["revision"],body="unexpected")[0],409)
        path = self.create()
        self.assertEqual(self.preview()["status"], "unchanged")
        duplicate = self.preview(title="别名",sources=[dict(title="同一篇",url="https://arxiv.org/abs/1706.03762")])
        self.assertIn(duplicate["status"],("protected","conflict","unchanged"))
        self.assertEqual(duplicate["path"],str(path.relative_to(self.vault)))
        self.assertEqual(len(list(self.vault.rglob("*.md"))),1)

    def test_update_protects_owner_and_rechecks_revision(self):
        path = self.create()
        with path.open("a") as stream:
            stream.write("私人内容\n")
        self.data.update(body="新导读",keywords=["模型"])
        preview = self.preview()
        self.assertTrue(preview["canUpdate"])
        self.assertNotIn("私人内容",str(preview))
        write=dict(action="write",revision=preview["revision"])
        self.assertEqual(self.preview(**write)["status"],"conflict")
        with path.open("a") as stream:
            stream.write("刚改过\n")
        self.assertEqual(self.call(**write,update=True)[0],409)
        new = self.preview()
        done = self.preview(action="write",revision=new["revision"],update=True)
        self.assertEqual(done["status"],"updated",done)
        text = path.read_text()
        for value in ('keywords: ["模型"]',"新导读","私人内容\n刚改过\n"):
            self.assertIn(value,text)
        path.write_text(text.replace("新导读","手工改过正文"))
        self.assertEqual(self.preview()["status"],"protected")
        self.assertNotIn("手工改过正文",str(self.preview()))

    def test_personal_snapshots_survive_guide_updates_and_personal_only_writes(self):
        self.data.update(personal="## 回读\n自己的回答", vaultId="b")
        path = self.create()
        guide, owner = path.read_text().split(v.END)
        self.assertNotIn("自己的回答",guide)
        self.assertIn("### 回读\n自己的回答",owner)
        self.assertEqual(self.preview()["status"],"unchanged")
        for body,personal in [("第二版导读",""),("","第二条个人笔记")]:
            result = self.preview(body=body,personal=personal)
            self.assertTrue(result["canUpdate"])
            self.assertNotIn("自己的回答",result["markdown"])
            self.assertEqual(self.preview(action="write",body=body,personal=personal,update=True,
                                          revision=result["revision"])["status"],"updated")
        self.assertIn("第二版导读",path.read_text())
        self.assertIn("第二条个人笔记",path.read_text())
        self.assertEqual(path.read_text().count("自己的回答"),1)

    def test_llm_templates_and_local_source(self):
        (self.llm / "01_Topics/Theory/注意力.md").touch()
        source = [dict(id="text-"+"0"*64,title="本地文档",url="")]
        path = self.create(vaultId="b",folder="03_Reading_Notes/Papers",sources=source)
        text = path.read_text()
        for value in ("[[01_Topics/Theory/注意力|注意力]]","已导读","[[阅读索引]]","## 我的理解与疑问"):
            self.assertIn(value,text)
        dupe = self.preview(vaultId="b",folder="",sources=source,title="别名")
        self.assertEqual(dupe["status"],"conflict")
        path = self.create(vaultId="b",folder="02_Series_Notes",kind="series",sources=[])
        self.assertIn("[[系列索引]]",path.read_text())

    def test_manual_and_path_protection(self):
        manual = self.vault/"手写.md"
        manual.write_text("---\nsource: arxiv:1706.03762\n---\n私密\n")
        result = self.preview(folder="")
        self.assertEqual(result["status"],"protected")
        self.assertNotIn("私密",str(result))
        for folder in ("../tmp","/tmp","a/../../b","c:\\windows",".obsidian","a/.hidden","90_Templates"):
            self.assertEqual(self.call(folder=folder)[0],400,folder)
        for title in ("../secret", "/tmp/a.md",".."):
            self.assertEqual(self.call(title=title)[0],400,title)
        self.assertEqual(self.call(vaultId=str(self.root))[0],400)
        self.assertEqual(self.call(body=v.PREFIX+"start a")[0],400)
        self.assertEqual(manual.read_text(),"---\nsource: arxiv:1706.03762\n---\n私密\n")

    def test_symlink_escape_and_collision(self):
        safe = self.preview()
        (self.vault/"阅读").symlink_to(self.root)
        self.assertEqual(self.call(action="write",revision=safe["revision"])[0],400)
        self.assertFalse((self.root/"项目").exists())
        (self.vault/"新文档.md").symlink_to(self.registry)
        self.assertEqual(self.call(folder="")[0],400)
        other = self.vault/"别的.md"
        other.write_text("私密")
        hit = self.preview(folder="",title="别的")
        self.assertEqual(hit["status"],"conflict")
        self.assertFalse(hit["canUpdate"])
        self.assertNotIn("私密",str(hit))


if __name__ == "__main__":
    unittest.main()
