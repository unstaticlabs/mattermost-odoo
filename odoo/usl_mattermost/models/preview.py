"""What one person sees of the records behind Odoo links, in Mattermost.

Everything here is read with the rights of the person who looks, as in Obsidian:
the cards and the rules are those of `usl_knowledge`. Nothing is stored.
"""

import re
from urllib.parse import parse_qs, unquote, urlsplit

from odoo import api, models

from odoo.addons.usl_knowledge.models.knowledge_note import without_code

FILES = "usl.knowledge.canvas"
# The page of a note or a canvas, /odoo/5/note, and the list with files open in it,
# /odoo/knowledge?notes=3-1-2: the current one is the last, unless `note` names it.
FILE_PAGE = re.compile(r"/odoo/(?:.*/)?(?P<id>[0-9]{1,9})/(?:note|canvas)/?")
OPEN_FILES = re.compile(r"/odoo/(?:.*/)?knowledge/?")
# A card says what a record is, not all that its list shows.
RECORD_FIELDS = 3
PROPERTIES = re.compile(r"\A---[ \t]*\n.*?\n---[ \t]*(?:\n|\Z)", re.S)
# Each part has an end: a long text with signs that nothing closes takes no longer than another one.
# What Obsidian does not show when somebody reads.
HIDDEN = re.compile(r"%%.*?%%|<!--(?:(?!<!--|-->).)*+-->", re.S)
# > [!note]- Title: Obsidian shows the title of the box, and not its kind.
BOX = re.compile(r"^(?P<quote>[ \t]*(?:>[ \t]*)+)\[![\w-]+\][+-]?[ \t]*(?P<title>[^\n]*)", re.M)
LINKS = re.compile(
    # [[Note#Heading|Text]], ![[Note]] and ![[Picture.png|300]].
    r"(?P<embed>!?)\[\[(?P<target>[^\[\]|#^\\\n]*+)(?P<heading>[^\[\]|\\\n]*+)(?:\\?\|(?P<name>[^\[\]\n]*+))?\]\]"
    # ![Text](Picture.png). One from a site shows as it is.
    r"|!\[(?P<picture>[^\[\]\n]*+)\]\((?!https?://)(?P<file>[^()\n]*+)\)"
    # The end of [Text](Note.md#Heading "Title").
    r"|\]\((?P<path><[^<>\n]++>|(?:[^()\s<>]|\([^()\s<>]*+\))++)(?:[ \t]+\"[^\"\n]*+\")?\)",
)
ELSEWHERE = re.compile(r"[a-z][a-z0-9+.-]*:|/", re.I)


def link(name, url):
    return f"[{name}]({url})" if url else name


def rewrite(text, marks, new):
    """The text with each of these marks written as `new` says, except in its code."""
    parts, at = [], 0
    for found in marks.finditer(without_code(text)):
        # What a mark shows may hold code, so it comes from the text itself.
        parts += [text[at:found.start()], new(found, lambda group, found=found: text[slice(*found.span(group))].strip())]
        at = found.end()
    return "".join([*parts, text[at:]])


def target_of(found):
    """The file that a link names, or nothing for a site and for a heading of the same note."""
    if found["target"] is not None:
        return found["target"].strip()
    address = (found["file"] or found["path"] or "").strip("<>")
    return "" if ELSEWHERE.match(address) else unquote(address.partition("#")[0])


class UslMattermostPreview(models.AbstractModel):
    _inherit = "usl.mattermost.service"

    @api.model
    def _files_of(self, user):
        """The Knowledge files, as this person reads them whatever the companies ticked in Odoo."""
        reader = self.env[FILES].with_user(user)
        return reader.with_context(lang=user.lang, tz=user.tz, allowed_company_ids=user.company_ids.ids)

    @api.model
    def _linked(self, Files, url):
        """The record that an address of this Odoo names. In a note, the address of a note stays a link."""
        if not Files._is_ours(url):
            return None
        link = urlsplit(url)
        if page := FILE_PAGE.fullmatch(link.path):
            return {"model": FILES, "id": int(page["id"])}
        if OPEN_FILES.fullmatch(link.path):
            query = parse_qs(link.query)
            last = (query.get("note") or query.get("notes") or [""])[0].split("-")[-1]
            return {"model": FILES, "id": int(last)} if re.fullmatch("[0-9]{1,9}", last) else None
        return Files._linked_record(url)

    @api.model
    def _file_url(self, file):
        return f"{file.get_base_url()}/odoo/{file.id}/{file.kind}"

    @api.model
    def _api_read_records(self, subject, urls):
        """One card for each address, None for one that leads to nothing this person can open."""
        user = self._user_for_subject(subject)
        if not user:
            return {"ok": True, "records": [None] * len(urls)}
        Files = self._files_of(user)
        cards = [card if card and not card.get("hidden") else None for card in Files._cards([self._linked(Files, url) for url in urls])]
        ids = {name: [card["id"] for card in cards if card and card["model"] == name] for name in ("project.task", FILES)}
        tasks = {task.id: task for task in Files.env["project.task"].browse(ids["project.task"])}
        files = {file.id: file for file in Files.browse(ids[FILES])}
        return {"ok": True, "records": [card and self._preview(card, tasks, files) for card in cards]}

    @api.model
    def _preview(self, card, tasks, files):
        shown = {"id": card["id"], "name": card["name"], "url": card["url"]}
        if card["model"] == "project.task":
            # A person may do a task of a project they do not follow.
            project = tasks[card["id"]].project_id._filtered_access("read")
            return {
                **shown,
                "type": "task",
                "project": project.name or None,
                "stage": card["stage"]["name"] if card["stage"] else None,
                "closed": card["closed"],
                "assignees": [person["name"] for person in card["users"]],
                "deadline": card["deadline"] or None,
                "late": card["late"],
            }
        if card["model"] == FILES:
            file = files[card["id"]]
            return {
                **shown,
                "type": file.kind,
                "url": self._file_url(file),
                "project": file.project_id.name,
                "excerpt": file.excerpt or "",
            }
        return {**shown, "type": "record", "kind": card["kind"], "fields": card["fields"][:RECORD_FIELDS]}

    @api.model
    def _api_read_note(self, subject, note_id):
        """The whole text of a note, or the words of a canvas."""
        user = self._user_for_subject(subject)
        Files = self._files_of(user) if user else self.env[FILES]
        found = Files.with_context(active_test=False).search([("id", "=", note_id)]) if user and Files.has_access("read") else Files
        file = found.with_env(Files.env)
        if not file:
            return {"ok": True, "note": None}
        return {
            "ok": True,
            "note": {
                "id": file.id,
                "type": file.kind,
                "name": file.name,
                "url": self._file_url(file),
                "project": file.project_id.name,
                "text": self._readable(file),
            },
        }

    @api.model
    def _readable(self, file):
        """The text as one reads it: its links lead to Odoo, and what Obsidian hides is not in it."""
        text = PROPERTIES.sub("", (file.text or "").replace("\r\n", "\n"))

        def box(found, said):
            return found["quote"] + (f"**{said('title')}**\n{found['quote']}" if said("title") else "")

        text = rewrite(rewrite(text, HIDDEN, lambda found, said: ""), BOX, box)
        # The name is above the text already.
        title, _, rest = text.lstrip().partition("\n")
        if title.strip() == f"# {file.name}":
            text = rest
        here = self._file_url(file)
        targets = {target_of(found) for found in LINKS.finditer(without_code(text))} - {""}
        leads = file._find(targets, file.path) if targets else {}

        def lead(found, said):
            target = target_of(found)
            url = self._file_url(leads[target]) if target and leads[target] else None
            if found["path"]:
                return found[0] if ELSEWHERE.match(found["path"].strip("<>")) else f"]({url or here})"
            shown = target.split("/")[-1].removesuffix(".md")
            if found["picture"] is not None or found["embed"]:
                # Only the page in Odoo has the pictures.
                return link(said("picture") or shown or "…", url or here)
            return link(said("name") or shown or said("heading").strip("#^"), url)

        return rewrite(text, LINKS, lead).strip()
