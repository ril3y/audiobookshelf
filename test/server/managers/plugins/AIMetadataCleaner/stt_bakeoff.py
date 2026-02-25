#!/usr/bin/env python3
"""
STT Model Bake-Off for Audiobook Intro Detection

Tests multiple speech-to-text models on audiobook audio samples to see which
best captures the intro metadata: title, author, narrator, series info.

Usage:
  pip install transformers torch torchaudio soundfile
  pip install nemo_toolkit[asr]   # optional, for NVIDIA models

  # Test a single audio file:
  python stt_bakeoff.py /path/to/audiobook.m4b

  # Test multiple files:
  python stt_bakeoff.py /path/to/book1.m4b /path/to/book2.mp3

  # Custom sample duration (default 60s):
  python stt_bakeoff.py --duration 90 /path/to/audiobook.m4b

  # Only run specific models:
  python stt_bakeoff.py --models whisper-turbo,parakeet-v2 /path/to/audiobook.m4b
"""

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

# ── Audio extraction ─────────────────────────────────────────────────────────

def extract_audio_sample(audio_path, duration=60):
    """Extract first N seconds as 16kHz mono WAV using ffmpeg."""
    tmp = tempfile.NamedTemporaryFile(suffix='.wav', delete=False)
    tmp.close()
    cmd = [
        'ffmpeg', '-y', '-i', str(audio_path),
        '-t', str(duration),
        '-acodec', 'pcm_s16le', '-ar', '16000', '-ac', '1',
        '-f', 'wav', tmp.name
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise RuntimeError(f"ffmpeg failed: {result.stderr[:500]}")
    return tmp.name


# ── Model runners ────────────────────────────────────────────────────────────

def run_whisper(audio_path, model_id, device="cuda"):
    """Run a Whisper-family model via HuggingFace transformers."""
    import torch
    from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor, pipeline

    torch_dtype = torch.float16 if device == "cuda" else torch.float32

    processor = AutoProcessor.from_pretrained(model_id)
    model = AutoModelForSpeechSeq2Seq.from_pretrained(
        model_id,
        torch_dtype=torch_dtype,
        low_cpu_mem_usage=True,
    ).to(device)

    pipe = pipeline(
        "automatic-speech-recognition",
        model=model,
        tokenizer=processor.tokenizer,
        feature_extractor=processor.feature_extractor,
        torch_dtype=torch_dtype,
        device=device,
    )

    result = pipe(
        audio_path,
        chunk_length_s=30,
        stride_length_s=5,
        generate_kwargs={
            "initial_prompt": "This is an audiobook. Transcribe the publisher, title, author, narrator, and series information from the introduction.",
        },
    )
    return result["text"]


def run_nemo(audio_path, model_id):
    """Run an NVIDIA NeMo ASR model (Parakeet, Canary, etc.)."""
    import nemo.collections.asr as nemo_asr

    model = nemo_asr.models.ASRModel.from_pretrained(model_name=model_id)
    transcriptions = model.transcribe([audio_path])

    # NeMo returns list of transcriptions (or list of Hypothesis objects)
    if transcriptions and len(transcriptions) > 0:
        t = transcriptions[0]
        if hasattr(t, 'text'):
            return t.text
        return str(t)
    return ""


# ── Metadata extraction ─────────────────────────────────────────────────────

def extract_metadata(text):
    """Try to extract book metadata from transcription text."""
    metadata = {
        "title": None,
        "author": None,
        "narrator": None,
        "series": None,
        "publisher": None,
    }

    lower = text.lower()

    # Publisher patterns
    pub_patterns = [
        r'(?:podium audio|audible (?:studios|frontiers)|recorded books|brilliance audio|tantor audio|blackstone audio|hachette audio|penguin random house|harper ?audio|simon .{1,5} schuster audio|macmillan audio)',
    ]
    for pat in pub_patterns:
        m = re.search(pat, lower)
        if m:
            metadata["publisher"] = text[m.start():m.end()]
            break

    # "presents <Title>" pattern
    m = re.search(r'presents\s+(.+?)(?:,\s*(?:written|by|book)|\.)', text, re.IGNORECASE)
    if m:
        metadata["title"] = m.group(1).strip()

    # "written by <Author>" or "by <Author>"
    m = re.search(r'(?:written by|by author)\s+(.+?)(?:,|\.|and narrated|narrated)', text, re.IGNORECASE)
    if m:
        metadata["author"] = m.group(1).strip()

    # "narrated by <Narrator>"
    m = re.search(r'narrated by\s+(.+?)(?:\.|,|$)', text, re.IGNORECASE)
    if m:
        metadata["narrator"] = m.group(1).strip()

    # Series: "book N of <Series>" or "<Series>, book N"
    m = re.search(r'book\s+(\d+)\s+(?:of|in)\s+(?:the\s+)?(.+?)(?:\s+series|,|\.)', text, re.IGNORECASE)
    if m:
        metadata["series"] = f"{m.group(2).strip()} #{m.group(1)}"
    else:
        m = re.search(r'(.+?),?\s+book\s+(\d+)', text, re.IGNORECASE)
        if m:
            metadata["series"] = f"{m.group(1).strip()} #{m.group(2)}"

    return metadata


# ── Model registry ───────────────────────────────────────────────────────────

MODELS = {
    "whisper-turbo": {
        "name": "Whisper Large v3 Turbo",
        "model_id": "openai/whisper-large-v3-turbo",
        "runner": "whisper",
        "size": "~1.6GB",
        "framework": "transformers",
    },
    "whisper-large-v3": {
        "name": "Whisper Large v3",
        "model_id": "openai/whisper-large-v3",
        "runner": "whisper",
        "size": "~3GB",
        "framework": "transformers",
    },
    "whisper-small": {
        "name": "Whisper Small",
        "model_id": "openai/whisper-small",
        "runner": "whisper",
        "size": "~460MB",
        "framework": "transformers",
    },
    "parakeet-v2": {
        "name": "Parakeet TDT 0.6B v2",
        "model_id": "nvidia/parakeet-tdt-0.6b-v2",
        "runner": "nemo",
        "size": "~600MB",
        "framework": "nemo_toolkit[asr]",
    },
    "parakeet-v3": {
        "name": "Parakeet TDT 0.6B v3",
        "model_id": "nvidia/parakeet-tdt-0.6b-v3",
        "runner": "nemo",
        "size": "~600MB",
        "framework": "nemo_toolkit[asr]",
    },
    "canary-1b": {
        "name": "Canary 1B v2",
        "model_id": "nvidia/canary-1b-v2",
        "runner": "nemo",
        "size": "~1GB",
        "framework": "nemo_toolkit[asr]",
    },
    "canary-qwen": {
        "name": "Canary Qwen 2.5B",
        "model_id": "nvidia/canary-qwen-2.5b",
        "runner": "nemo",
        "size": "~5GB",
        "framework": "nemo_toolkit[asr]",
    },
}


# ── Main ─────────────────────────────────────────────────────────────────────

def check_gpu():
    """Check for CUDA GPU availability."""
    try:
        import torch
        if torch.cuda.is_available():
            name = torch.cuda.get_device_name(0)
            mem = torch.cuda.get_device_properties(0).total_memory / (1024**3)
            return True, f"{name} ({mem:.1f}GB)"
        return False, "No CUDA GPU detected"
    except ImportError:
        return False, "PyTorch not installed"


def check_framework(framework):
    """Check if required framework is available."""
    try:
        if framework.startswith("nemo"):
            import nemo.collections.asr  # noqa: F401
        else:
            import transformers  # noqa: F401
        return True
    except ImportError:
        return False


def run_bakeoff(audio_files, duration, model_keys, device):
    """Run the bake-off across all models and audio files."""
    results = []

    for audio_path in audio_files:
        print(f"\n{'='*80}")
        print(f"  Audio: {Path(audio_path).name}")
        print(f"{'='*80}")

        # Extract audio sample
        print(f"  Extracting first {duration}s of audio...")
        try:
            wav_path = extract_audio_sample(audio_path, duration)
        except Exception as e:
            print(f"  ERROR extracting audio: {e}")
            continue

        file_results = {"file": str(audio_path), "models": {}}

        for key in model_keys:
            model_info = MODELS[key]
            print(f"\n  --- {model_info['name']} ({model_info['model_id']}) ---")

            # Check framework
            if not check_framework(model_info["framework"]):
                print(f"  SKIPPED: {model_info['framework']} not installed")
                file_results["models"][key] = {"error": f"{model_info['framework']} not installed"}
                continue

            try:
                start = time.time()
                if model_info["runner"] == "whisper":
                    text = run_whisper(wav_path, model_info["model_id"], device)
                elif model_info["runner"] == "nemo":
                    text = run_nemo(wav_path, model_info["model_id"])
                else:
                    print(f"  SKIPPED: Unknown runner '{model_info['runner']}'")
                    continue
                elapsed = time.time() - start

                metadata = extract_metadata(text)

                print(f"  Time: {elapsed:.1f}s")
                print(f"  Transcription: {text[:300]}{'...' if len(text) > 300 else ''}")
                print(f"  Extracted metadata:")
                for k, v in metadata.items():
                    if v:
                        print(f"    {k}: {v}")

                file_results["models"][key] = {
                    "transcription": text,
                    "metadata": metadata,
                    "time_seconds": round(elapsed, 1),
                }
            except Exception as e:
                print(f"  ERROR: {e}")
                file_results["models"][key] = {"error": str(e)}

        # Cleanup
        try:
            os.unlink(wav_path)
        except OSError:
            pass

        results.append(file_results)

    return results


def print_summary(results):
    """Print a comparison summary table."""
    print(f"\n\n{'='*80}")
    print("  SUMMARY — Metadata Extraction Comparison")
    print(f"{'='*80}")

    fields = ["title", "author", "narrator", "series", "publisher"]

    for file_result in results:
        print(f"\n  File: {Path(file_result['file']).name}")
        print(f"  {'Model':<28} {'Time':>6}  {'Title':<20} {'Author':<20} {'Narrator':<20} {'Series':<20}")
        print(f"  {'-'*28} {'-'*6}  {'-'*20} {'-'*20} {'-'*20} {'-'*20}")

        for key, data in file_result["models"].items():
            name = MODELS[key]["name"][:27]
            if "error" in data:
                print(f"  {name:<28} {'--':>6}  {data['error']}")
                continue

            t = f"{data['time_seconds']}s"
            meta = data.get("metadata", {})
            title = (meta.get("title") or "-")[:19]
            author = (meta.get("author") or "-")[:19]
            narrator = (meta.get("narrator") or "-")[:19]
            series = (meta.get("series") or "-")[:19]
            print(f"  {name:<28} {t:>6}  {title:<20} {author:<20} {narrator:<20} {series:<20}")


def main():
    parser = argparse.ArgumentParser(description="STT Model Bake-Off for Audiobook Intros")
    parser.add_argument("audio_files", nargs="+", help="Audio file paths to test")
    parser.add_argument("--duration", type=int, default=60, help="Seconds of audio to extract (default: 60)")
    parser.add_argument("--models", type=str, default=None,
                        help=f"Comma-separated model keys to test. Available: {','.join(MODELS.keys())}")
    parser.add_argument("--cpu", action="store_true", help="Force CPU even if GPU available")
    parser.add_argument("--output", type=str, default=None, help="Save full results to JSON file")
    args = parser.parse_args()

    # Check GPU
    has_gpu, gpu_info = check_gpu()
    device = "cpu" if args.cpu or not has_gpu else "cuda"
    print(f"GPU: {gpu_info}")
    print(f"Device: {device}")

    # Validate audio files
    audio_files = []
    for f in args.audio_files:
        if os.path.isfile(f):
            audio_files.append(f)
        else:
            print(f"WARNING: File not found: {f}")
    if not audio_files:
        print("ERROR: No valid audio files provided")
        sys.exit(1)

    # Select models
    if args.models:
        model_keys = [k.strip() for k in args.models.split(",")]
        invalid = [k for k in model_keys if k not in MODELS]
        if invalid:
            print(f"ERROR: Unknown models: {', '.join(invalid)}")
            print(f"Available: {', '.join(MODELS.keys())}")
            sys.exit(1)
    else:
        model_keys = list(MODELS.keys())

    print(f"Models to test: {', '.join(model_keys)}")
    print(f"Audio files: {len(audio_files)}")
    print(f"Sample duration: {args.duration}s")

    # Run
    results = run_bakeoff(audio_files, args.duration, model_keys, device)

    # Summary
    print_summary(results)

    # Save JSON
    if args.output:
        with open(args.output, "w") as f:
            json.dump(results, f, indent=2)
        print(f"\nFull results saved to: {args.output}")


if __name__ == "__main__":
    main()
