"""Run from backend/: python -m unittest test_report_routes."""
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

import report_routes
import storage
from auth import get_current_user

USER_ID = "00000000-0000-4000-8000-000000000001"
REPORT_ID = "00000000-0000-4000-8000-000000000002"


def fake_client(rows):
    """A Supabase client whose every query resolves to `rows`."""
    query = Mock()
    for name in ("select", "update", "eq"):
        getattr(query, name).return_value = query
    query.execute.return_value = SimpleNamespace(data=rows)
    client = Mock()
    client.table.return_value = query
    client.storage.from_.return_value.create_signed_url.return_value = {"signedURL": "https://x/audio"}
    return client, query


class ReportRouteTests(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(report_routes.router)
        app.dependency_overrides[get_current_user] = lambda: {"sub": USER_ID}
        self.http = TestClient(app)
        enabled = patch.object(storage, "is_enabled", return_value=True)
        enabled.start()
        self.addCleanup(enabled.stop)

    def use(self, rows):
        client, query = fake_client(rows)
        patcher = patch.object(storage, "get_client", return_value=client)
        patcher.start()
        self.addCleanup(patcher.stop)
        return client, query

    def test_marks_are_merged_and_the_analysis_is_kept(self):
        _, query = self.use([{"id": REPORT_ID, "data": {"segments": [1], "title": "Old"}}])
        body = {"marks": {"12": {"note": "Ask again", "verdict": "wrong", "heard": "sad"}}}
        self.assertEqual(self.http.patch(f"/api/reports/{REPORT_ID}", json=body).status_code, 200)
        saved = query.update.call_args.args[0]["data"]
        self.assertEqual(saved, {"segments": [1], "title": "Old", **body})

    def test_every_query_is_limited_to_the_owner(self):
        _, query = self.use([{"id": REPORT_ID, "data": {}}])
        self.http.patch(f"/api/reports/{REPORT_ID}", json={"title": "New"})
        owner_checks = [c for c in query.eq.call_args_list if c.args == ("user_id", USER_ID)]
        self.assertEqual(len(owner_checks), 2)

    def test_the_analysis_itself_cannot_be_changed(self):
        _, query = self.use([{"id": REPORT_ID, "data": {}}])
        for body in ({"audio_path": "other/file.wav"}, {"segments": []}, {}):
            self.assertIn(self.http.patch(f"/api/reports/{REPORT_ID}", json=body).status_code, (400, 422))
        query.update.assert_not_called()

    def test_bad_marks_are_rejected(self):
        self.use([{"id": REPORT_ID, "data": {}}])
        for marks in ({"abc": {}}, {"1": {"heard": "bored"}}, {"1": {"note": "x" * 2001}}):
            response = self.http.patch(f"/api/reports/{REPORT_ID}", json={"marks": marks})
            self.assertEqual(response.status_code, 422)

    def test_someone_elses_report_is_not_found(self):
        self.use([])
        self.assertEqual(self.http.patch(f"/api/reports/{REPORT_ID}", json={"title": "x"}).status_code, 404)
        self.assertEqual(self.http.get(f"/api/reports/{REPORT_ID}/audio").status_code, 404)

    def test_audio_link_for_an_owned_recording(self):
        self.use([{"id": REPORT_ID, "data": {"audio_path": f"{USER_ID}/a.mp3"}}])
        self.assertEqual(self.http.get(f"/api/reports/{REPORT_ID}/audio").json(), {"url": "https://x/audio"})

    def test_audio_outside_the_users_folder_is_never_signed(self):
        for path in ("other/a.mp3", f"/{USER_ID}/a.mp3", f"{USER_ID}/../other/a.mp3", None):
            client, _ = self.use([{"id": REPORT_ID, "data": {"audio_path": path}}])
            self.assertEqual(self.http.get(f"/api/reports/{REPORT_ID}/audio").status_code, 404)
            client.storage.from_.assert_not_called()


if __name__ == "__main__":
    unittest.main()
