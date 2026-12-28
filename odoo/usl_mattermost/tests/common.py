import json
import time
import uuid
from unittest.mock import patch

from odoo import Command
from odoo.tests import HttpCase

from .. import signing

PLUGIN_KEY = "plugin-key-for-tests-" + "p" * 20
WEBHOOK_KEY = "webhook-key-for-tests-" + "w" * 20


def _test_keys(env_var, _default):
    return [PLUGIN_KEY] if env_var == signing.PLUGIN_KEY_ENV else [WEBHOOK_KEY]


class MattermostCase(HttpCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.provider = cls.env.ref("usl_pocketid.provider_pocketid")
        cls.provider._usl_pocketid_environment_write(
            {
                "enabled": True,
                "client_id": "odoo-client",
                "auth_endpoint": "https://id.example.test/authorize",
                "token_endpoint": "https://id.example.test/token",
                "jwks_uri": "https://id.example.test/jwks",
                "usl_oidc_issuer": "https://id.example.test",
                "usl_public_base_url": "https://odoo.example.test",
                "usl_required_group": "odoo-preprod",
            },
        )
        project_user = cls.env.ref("project.group_project_user")
        project_manager = cls.env.ref("project.group_project_manager")
        cls.manager = cls._user("manager", project_manager)
        cls.member = cls._user("member", project_user)
        cls.outsider = cls._user("outsider", project_user)
        Projects = cls.env["project.project"].with_context(mail_create_nolog=True)
        cls.open_project = Projects.create(
            {"name": "Open project", "privacy_visibility": "employees"},
        )
        cls.private_project = Projects.create(
            {"name": "Private project", "privacy_visibility": "followers"},
        )
        cls.private_project.message_subscribe(partner_ids=cls.member.partner_id.ids)
        Tasks = cls.env["project.task"].with_context(mail_create_nolog=True)
        cls.open_task = Tasks.create(
            {
                "name": "Open task",
                "project_id": cls.open_project.id,
                "user_ids": [Command.set(cls.member.ids)],
            },
        )
        cls.private_task = Tasks.create(
            {"name": "Private task", "project_id": cls.private_project.id},
        )

    @classmethod
    def _user(cls, name, group):
        user = cls.env["res.users"].with_context(no_reset_password=True).create(
            {
                "login": f"{name}@example.test",
                "name": name.capitalize(),
                "email": f"{name}@example.test",
                "company_id": cls.env.company.id,
                "company_ids": [Command.set(cls.env.company.ids)],
                "group_ids": [Command.set((cls.env.ref("base.group_user") | group).ids)],
                "usl_pocketid_access": True,
                "usl_identity_classification": "active",
            },
        )
        cls.env["usl.oidc.identity"].create(
            {
                "issuer": cls.provider.usl_oidc_issuer,
                "subject": f"subject-{name}",
                "provider_id": cls.provider.id,
                "user_id": user.id,
            },
        )
        return user

    def setUp(self):
        super().setUp()
        self.startPatcher(patch.object(signing, "load_keys", side_effect=_test_keys))

    # --- helpers --------------------------------------------------------

    def _post(self, path, payload, *, key=PLUGIN_KEY, timestamp=None, raw=None, query=""):
        if raw is None and isinstance(payload, dict) and "rid" not in payload:
            payload = {**payload, "rid": uuid.uuid4().hex}
        body = raw if raw is not None else json.dumps(payload).encode()
        timestamp = int(time.time()) if timestamp is None else timestamp
        headers = {
            "Content-Type": "application/json",
            "X-USL-Timestamp": str(timestamp),
            "X-USL-Signature": signing.signature(key, timestamp, "POST", path, body),
        }
        return self.url_open(path + query, data=body, headers=headers)
