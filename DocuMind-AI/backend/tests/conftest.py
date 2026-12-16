import os, tempfile
# Isolated DATA_DIR / DB for the whole test session, set BEFORE app import.
_tmp = tempfile.mkdtemp(prefix="documind-test-")
os.environ["DATA_DIR"] = _tmp
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp}/test.db"
os.environ["JWT_SECRET"] = "test-secret"
os.environ.pop("GEMINI_API_KEY", None)

import fitz
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app import db as dbmod

dbmod.init_db()

@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c

_counter = [0]
@pytest.fixture()
def auth(client):
    _counter[0] += 1
    email = f"user{_counter[0]}@example.com"
    r = client.post("/api/auth/register",
                    json={"email": email, "password": "secret123", "name": "Test"})
    assert r.status_code == 201, r.text
    token = r.json()["token"]
    return {"Authorization": f"Bearer {token}"}

def make_pdf(pages_text):
    doc = fitz.open()
    for text in pages_text:
        page = doc.new_page()
        page.insert_textbox(fitz.Rect(50, 50, 550, 750), text, fontsize=11)
    data = doc.tobytes()
    doc.close()
    return data

SAMPLE_PAGES = [
    ("Introduction. This study investigates breast ultrasound classification using deep learning. "
     "The objective of this research is to classify breast ultrasound images into benign, "
     "malignant, and normal categories. Early detection of breast cancer improves patient survival. "
     "The dataset contains ultrasound images collected from clinical examinations."),
    ("Methodology. We trained an EfficientNet-B3 ensemble with three random seeds. "
     "The model was trained for fifty epochs using the AdamW optimizer and cross entropy loss. "
     "Data augmentation included horizontal flipping, rotation, and brightness adjustment. "
     "Grad-CAM was used to generate visual explanations for every prediction."),
    ("Results. The EfficientNet-B3 ensemble achieved an accuracy of 96.58 percent on the test set. "
     "The macro F1 score reached 96.78 percent and the ROC AUC was 99.29 percent. "
     "Normal cases were classified perfectly with twenty out of twenty correct predictions. "
     "The ensemble outperformed the single model baseline by a clear margin."),
]
