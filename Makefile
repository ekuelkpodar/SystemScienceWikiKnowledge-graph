PY := .venv/bin/python
export PYTHONHASHSEED := 0

.PHONY: all venv fetch build clean-data analysis ml test web

all: fetch build clean-data analysis ml

venv:
	uv venv --python 3.11 .venv
	uv pip install --python $(PY) -r requirements.txt

# Wikidata SPARQL; every response cached in data/raw/ so reruns are offline & free
fetch:
	cd pipeline && ../$(PY) fetch.py edges
	cd pipeline && ../$(PY) fetch.py informal
	cd pipeline && ../$(PY) fetch.py humans
	cd pipeline && ../$(PY) fetch.py claims
	cd pipeline && ../$(PY) fetch.py labels
	cd pipeline && ../$(PY) fetch.py sitelinks
	cd pipeline && ../$(PY) fetch.py values
	cd pipeline && ../$(PY) fetch.py ancestry
	cd pipeline && ../$(PY) fetch.py ext_inst

build:
	cd pipeline && ../$(PY) build.py
	cd pipeline && ../$(PY) phase1_orphan_check.py

clean-data:
	cd pipeline && ../$(PY) clean.py

analysis:
	cd analysis && ../$(PY) ancestry.py
	cd analysis && ../$(PY) fertility.py
	cd analysis && ../$(PY) fieldflow.py
	cd analysis && ../$(PY) network.py
	cd analysis && ../$(PY) geography.py

ml:
	cd ml && ../$(PY) linkpred.py

test:
	$(PY) -m pytest -q tests
