import os
import sys
from pathlib import Path

# Set before api.py is imported: a dummy token and an unroutable base URL, so a test that
# forgets to point at the fake can never reach the real Readwise with a real token.
os.environ["READWISE_TOKEN"] = "test-fake-token"
os.environ["READWISE_API"] = "http://127.0.0.1:9/never-real-readwise"

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "dev")]
