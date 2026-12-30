"""Train all models, save best + metrics.json.  Run: python train.py (from backend/)"""
import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from app.ml import train
if __name__ == "__main__":
    print(json.dumps(train(), indent=2))
