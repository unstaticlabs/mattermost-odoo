import time

from odoo import Command
from odoo.exceptions import AccessError
from odoo.models import get_public_method
from odoo.tests import tagged

from .common import MattermostCase


@tagged("post_install", "-at_install", "usl_mattermost")
class TestMattermostPreview(MattermostCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.Files = cls.env["usl.knowledge.canvas"].sudo()
        cls.note = cls._file(cls.open_project, "Week.md", "# Week\n\nWe chose **blue**.")
        cls.secret = cls._file(cls.private_project, "Secret.md", "The price.")
        cls.canvas = cls._file(cls.open_project, "Map.canvas", "First card\n\nSecond card")
        cls.site = cls.base_url()

    @classmethod
    def _file(cls, project, name, text):
        return cls.Files.create({"name": name.rpartition(".")[0], "project_id": project.id, "path": f"{project.name}/{name}", "text": text})

    def _records(self, who, *paths):
        response = self._post("/usl/mattermost/records/read", {"v": 1, "user": f"subject-{who}", "urls": [self.site + path for path in paths]})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()["records"]

    def _note(self, who, file):
        response = self._post("/usl/mattermost/note/read", {"v": 1, "user": f"subject-{who}", "id": file.id})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()["note"]

    def test_rpc_cannot_call_the_previews(self):
        for name in ("_api_read_records", "_api_read_note"):
            with self.assertRaises(AccessError):
                get_public_method(self.env["usl.mattermost.service"], name)

    def test_each_person_sees_what_they_may_open(self):
        paths = [
            f"/odoo/project.task/{self.open_task.id}",
            f"/odoo/project.task/{self.private_task.id}",
            f"/odoo/{self.note.id}/note",
            f"/odoo/{self.secret.id}/note",
        ]
        self.assertEqual([one and one["name"] for one in self._records("member", *paths)], ["Open task", "Private task", "Week", "Secret"])
        # Nothing says that the others exist.
        self.assertEqual([one and one["name"] for one in self._records("outsider", *paths)], ["Open task", None, "Week", None])
        self.assertEqual(self._records("nobody", *paths), [None] * 4)
        self.assertEqual(self._note("member", self.secret)["text"], "The price.")
        self.assertIsNone(self._note("outsider", self.secret))
        self.assertIsNone(self._note("nobody", self.note))
        # Rights end at once.
        self.private_project.message_unsubscribe(self.member.partner_id.ids)
        self.assertIsNone(self._note("member", self.secret))

    def test_a_note_that_is_archived_or_deleted(self):
        page = f"/odoo/{self.note.id}/note"
        self.note.active = False
        self.assertEqual(self._records("member", page)[0]["name"], "Week")
        self.assertEqual(self._note("member", self.note)["text"], "We chose **blue**.")
        self.note.unlink()
        self.assertEqual(self._records("member", page), [None])
        self.assertIsNone(self._note("member", self.note))

    def test_another_company(self):
        company = self.env["res.company"].create({"name": "Elsewhere"})
        project = self.env["project.project"].create({"name": "Away", "privacy_visibility": "employees", "company_id": company.id})
        task = self.env["project.task"].create({"name": "Away task", "project_id": project.id})
        note = self._file(project, "Away.md", "Far.")
        contact = self.env["res.partner"].create({"name": "Away contact", "company_id": company.id})
        paths = [f"/odoo/project.task/{task.id}", f"/odoo/{note.id}/note", f"/odoo/res.partner/{contact.id}"]
        self.assertEqual(self._records("member", *paths), [None] * 3)
        self.assertIsNone(self._note("member", note))
        # A second company counts, although nobody ticks it here.
        self.member.company_ids = [Command.link(company.id)]
        self.assertEqual([one["name"] for one in self._records("member", *paths)], ["Away task", "Away", "Away contact"])
        self.assertEqual(self._note("member", note)["text"], "Far.")

    def test_a_task(self):
        stage = self.env["project.task.type"].create({"name": "Doing", "project_ids": [Command.link(self.open_project.id)]})
        self.open_task.write({"stage_id": stage.id, "date_deadline": "2020-01-02 10:00:00"})
        [task] = self._records("outsider", f"/odoo/project/{self.open_project.id}/tasks/{self.open_task.id}")
        self.assertEqual(task, {
            "type": "task", "id": self.open_task.id, "name": "Open task", "url": f"{self.site}/odoo/project.task/{self.open_task.id}",
            "project": "Open project", "stage": "Doing", "closed": False, "assignees": ["Member"], "deadline": "2020-01-02", "late": True,
        })
        # A task of a project that the person does not follow does not name it.
        self.private_task.user_ids = self.outsider
        [task] = self._records("outsider", f"/odoo/project.task/{self.private_task.id}")
        self.assertEqual((task["name"], task["project"]), ("Private task", None))

    def test_a_note_and_a_canvas(self):
        url = f"{self.site}/odoo/{self.note.id}/note"
        card = {"type": "note", "id": self.note.id, "name": "Week", "url": url, "project": "Open project", "excerpt": "We chose blue."}
        paths = [f"/odoo/{self.note.id}/note", f"/odoo/usl.knowledge.canvas/{self.note.id}", f"/odoo/knowledge/{self.note.id}/note?heading=x", f"/odoo/knowledge?view_type=usl_folders&notes={self.canvas.id}-{self.note.id}", f"/odoo/knowledge?notes={self.note.id}-{self.canvas.id}&note={self.note.id}"]
        self.assertEqual(self._records("outsider", *paths), [card] * len(paths))
        self.assertEqual(self._note("outsider", self.note), {"id": self.note.id, "type": "note", "name": "Week", "url": url, "project": "Open project", "text": "We chose **blue**."})
        [canvas] = self._records("outsider", f"/odoo/{self.canvas.id}/canvas")
        self.assertEqual((canvas["type"], canvas["url"]), ("canvas", f"{self.site}/odoo/{self.canvas.id}/canvas"))
        self.assertEqual(self._note("outsider", self.canvas)["text"], "First card\n\nSecond card")

    def test_other_records_and_other_addresses(self):
        contact = self.env["res.partner"].create({"name": "Glass maker", "email": "glass@example.com", "phone": "1", "city": "Nice"})
        [maker, *others] = self._records("member", f"/odoo/res.partner/{contact.id}", "/odoo/settings", f"/odoo/project.task/{2**40}", "/odoo/knowledge", "/odoo/knowledge?notes=a-b", f"/odoo/{2**40}/note")
        self.assertEqual((maker["type"], maker["name"], maker["kind"]), ("record", "Glass maker", "Contact"))
        self.assertLessEqual(len(maker["fields"]), 3)
        self.assertEqual(others, [None] * 5)
        response = self._post("/usl/mattermost/records/read", {"v": 1, "user": "subject-member", "urls": [f"https://example.com/odoo/project.task/{self.open_task.id}"]})
        self.assertEqual(response.json()["records"], [None])
        for urls in ("https://a", [1], ["https://a"] * 101):
            self.assertEqual(self._post("/usl/mattermost/records/read", {"v": 1, "user": "subject-member", "urls": urls}).status_code, 400)

    def test_the_text_that_one_reads(self):
        here, map_ = (f"{self.site}/odoo/{file.id}/{file.kind}" for file in (self.note, self.canvas))
        self.note.text = "\r\n".join([
            "---", "date: 2026-12-28", "---", "", "# Week", "",
            "See [[Map.canvas|the map]], [[Secret]] and [it](Map.canvas). %%To check%%",
            "![[Photos/Shop.png|300]] ![A shelf](shelf.png) ![web](https://example.com/a.png)",
            "| [[Map.canvas\\|map]] | [web](https://example.com) | [gone](Gone.md) |",
            "![[Map.canvas]] ![[Plan]] [[#Monday|see]] [up](#Monday) [[Map.canvas#One]]",
            "`[[Map.canvas]] %%kept%%` [[Map.canvas|`map` of %%x%%]] ![`shelf`](shelf.png)",
            "> [!note]- To decide %%soon%%",
            "> Blue?",
        ])
        self.assertEqual(self._note("outsider", self.note)["text"].split("\n"), [
            f"See [the map]({map_}), Secret and [it]({map_}). ",
            f"[Shop.png]({here}) [A shelf]({here}) ![web](https://example.com/a.png)",
            f"| [map]({map_}) | [web](https://example.com) | [gone]({here}) |",
            f"[Map.canvas]({map_}) [Plan]({here}) see [up]({here}) [Map.canvas]({map_})",
            f"`[[Map.canvas]] %%kept%%` [`map` of]({map_}) [`shelf`]({here})",
            "> **To decide**",
            "> ",
            "> Blue?",
        ])
        # Signs that nothing closes take no longer than words.
        start = time.process_time()
        for odd in ("[", "[[a", "![", "![[a", "[](", "![](", "](a(", "](()", "<!--", "%%", "`", "](", "<", "> ", "> [!a]", "[[a|", "\\|"):
            for text in (odd * 30000, f"![[{odd * 30000}", f"{odd}\n" * 30000):
                self.note.text = text
                self.env["usl.mattermost.service"]._readable(self.note)
        self.assertLess(time.process_time() - start, 20)
        self.note.text = False
        self.assertEqual(self._note("outsider", self.note)["text"], "")
