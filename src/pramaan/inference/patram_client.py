from __future__ import annotations

import hashlib
import json
import os
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from PIL import Image


@dataclass
class PatramResponse:
    raw_output: str
    parsed_json: dict[str, Any] | None
    abstained: bool
    is_mock: bool
    cache_hit: bool
    latency_ms: float
    cache_key: str


class PatramClient:
    """
    Inference client for bharatgenai/Patram1.5-7B with:
    - Real Transformers (BF16 / 4-bit) or vLLM OpenAI-compatible inference
    - Deterministic mock/fixture mode when GPU or HF_TOKEN is unavailable
    - Content-addressed disk cache keyed by image_hash + prompt_hash + model + quantization
    - Raw JSONL audit logging of every prompt and response
    """

    def __init__(
        self,
        model_id: str | None = None,
        revision: str | None = None,
        device: str | None = None,
        quantization: str = "bf16",
        cache_dir: str | Path | None = None,
        raw_log_path: str | Path | None = None,
        mock_mode: bool | None = None,
        max_new_tokens: int = 1024,
        temperature: float = 0.0,
    ) -> None:
        self.model_id = model_id or os.getenv("PATRAM_MODEL_ID", "bharatgenai/Patram1.5-7B")
        self.revision = revision or os.getenv("PATRAM_REVISION")
        self.device = device or os.getenv("DEVICE", "auto")
        self.quantization = quantization
        self.cache_dir = Path(cache_dir or os.getenv("CACHE_DIR", "outputs/cache"))
        self.raw_log_path = Path(raw_log_path or "outputs/raw_patram_calls.jsonl")
        self.max_new_tokens = max_new_tokens
        self.temperature = temperature

        env_mock = os.getenv("MOCK_PATRAM")
        if env_mock is not None:
            self.mock_mode = env_mock.strip() in ("1", "true", "True", "yes")
        elif mock_mode is not None:
            self.mock_mode = mock_mode
        else:
            self.mock_mode = not self._can_run_real_inference()

        if not self.mock_mode and not os.getenv("HF_TOKEN"):
            raise RuntimeError(
                "MOCK_PATRAM=0 (real inference) requires HF_TOKEN to be set. "
                "Refusing to silently fall back to mock mode."
            )

        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.raw_log_path.parent.mkdir(parents=True, exist_ok=True)

        self._processor: Any = None
        self._model: Any = None
        self._mock_fixtures: dict[str, dict[str, Any]] = {}

        mode_label = "MOCK" if self.mock_mode else "REAL"
        print(
            f"Patram client mode: {mode_label}, model={self.model_id}, "
            f"quant={self.quantization}, device={self.device}"
        )

    @staticmethod
    def _can_run_real_inference() -> bool:
        if os.getenv("PATRAM_VLLM_URL"):
            return True
        try:
            import torch  # type: ignore
            import transformers  # type: ignore

            return bool(torch.cuda.is_available() and os.getenv("HF_TOKEN"))
        except ImportError:
            return False

    def register_mock_fixture(self, doc_id: str, fixture: dict[str, Any]) -> None:
        """Register deterministic mock fixture keyed by doc_id for offline evaluation."""
        self._mock_fixtures[doc_id] = fixture

    @staticmethod
    def _hash_bytes(data: bytes) -> str:
        return hashlib.sha256(data).hexdigest()[:16]

    def _build_cache_key(self, image_path: Path, prompt: str, region_tag: str = "full") -> str:
        img_hash = self._hash_bytes(image_path.read_bytes()) if image_path.exists() else "missing"
        prompt_hash = self._hash_bytes(prompt.encode("utf-8"))
        mode_tag = "mock" if self.mock_mode else "real"
        q_tag = f"{self.quantization}_mode={mode_tag}_{region_tag}"
        raw = f"{img_hash}:{prompt_hash}:{self.model_id}:{q_tag}"
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]

    def _log_raw_call(self, record: dict[str, Any]) -> None:
        with self.raw_log_path.open("a", encoding="utf-8") as f:
            f.write(json.dumps(record, ensure_ascii=False) + "\n")

    @staticmethod
    def detect_abstention(raw_output: str, parsed: dict[str, Any] | None = None) -> bool:
        low = raw_output.strip().lower()
        if not low or any(tok in low for tok in ("<abstain>", "unreadable", "cannot determine", "not visible")):
            return True
        if parsed and parsed.get("abstain") is True:
            return True
        return False

    @staticmethod
    def _extract_json_block(text: str) -> dict[str, Any] | None:
        text = text.strip()
        if text.startswith("```"):
            lines = [ln for ln in text.splitlines() if not ln.strip().startswith("```")]
            text = "\n".join(lines).strip()
        try:
            obj = json.loads(text)
            return obj if isinstance(obj, dict) else None
        except json.JSONDecodeError:
            start = text.find("{")
            end = text.rfind("}")
            if start != -1 and end > start:
                try:
                    obj = json.loads(text[start : end + 1])
                    return obj if isinstance(obj, dict) else None
                except json.JSONDecodeError:
                    return None
        return None

    def _ensure_transformers_loaded(self) -> None:
        if self._model is not None:
            return
        import torch  # type: ignore
        from huggingface_hub import HfApi  # type: ignore
        from transformers import AutoModelForImageTextToText, AutoProcessor  # type: ignore

        token = os.getenv("HF_TOKEN")
        if not self.revision:
            # Resolve and pin exact commit SHA before loading with trust_remote_code=True
            info = HfApi(token=token).model_info(self.model_id)
            self.revision = info.sha
            print(f"Pinned {self.model_id} revision: {self.revision}")

        kwargs: dict[str, Any] = {
            "token": token,
            "revision": self.revision,
            "device_map": self.device,
            "trust_remote_code": True,
        }
        if self.quantization == "4bit":
            from transformers import BitsAndBytesConfig  # type: ignore

            kwargs["quantization_config"] = BitsAndBytesConfig(
                load_in_4bit=True,
                bnb_4bit_compute_dtype=torch.bfloat16,
            )
        else:
            kwargs["torch_dtype"] = torch.bfloat16

        self._processor = AutoProcessor.from_pretrained(
            self.model_id,
            token=token,
            revision=self.revision,
            trust_remote_code=True,
        )
        self._model = AutoModelForImageTextToText.from_pretrained(self.model_id, **kwargs)

    def _infer_real(self, image_path: Path, prompt: str) -> str:
        vllm_url = os.getenv("PATRAM_VLLM_URL")
        if vllm_url:
            import base64
            import httpx

            b64 = base64.b64encode(image_path.read_bytes()).decode("ascii")
            payload = {
                "model": self.model_id,
                "temperature": self.temperature,
                "max_tokens": self.max_new_tokens,
                "messages": [
                    {
                        "role": "user",
                        "content": [
                            {"type": "text", "text": prompt},
                            {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}},
                        ],
                    }
                ],
            }
            api_key = os.getenv("PATRAM_API_KEY")
            headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
            with httpx.Client(timeout=60.0) as client:
                r = client.post(f"{vllm_url.rstrip('/')}/chat/completions", json=payload, headers=headers)
                r.raise_for_status()
                return r.json()["choices"][0]["message"]["content"]

        self._ensure_transformers_loaded()
        img = Image.open(image_path).convert("RGB")
        messages = [
            {
                "role": "user",
                "content": [
                    {"type": "image"},
                    {"type": "text", "text": prompt},
                ],
            }
        ]
        text_prompt = self._processor.apply_chat_template(messages, add_generation_prompt=True)
        inputs = self._processor(text=text_prompt, images=[img], return_tensors="pt").to(self._model.device)
        output_ids = self._model.generate(
            **inputs,
            max_new_tokens=self.max_new_tokens,
            do_sample=self.temperature > 0.0,
        )
        gen_ids = output_ids[:, inputs["input_ids"].shape[1] :]
        return self._processor.batch_decode(gen_ids, skip_special_tokens=True)[0]

    def _infer_mock(
        self,
        image_path: Path,
        prompt: str,
        doc_id: str | None = None,
        prompt_variant: str = "vanilla",
        region_field: str | None = None,
    ) -> str:
        fixture = self._mock_fixtures.get(doc_id or image_path.stem)
        if fixture is None:
            return json.dumps(
                {
                    "doc_id": doc_id or image_path.stem,
                    "abstain": True,
                    "note": "No mock fixture registered for smoke/page; abstaining safely.",
                }
            )

        if region_field is not None:
            retry_map = fixture.get("region_retry", {})
            val = retry_map.get(region_field)
            if val is None:
                return json.dumps({"field": region_field, "value": None, "abstain": True, "confidence": 0.25})
            return json.dumps(val, ensure_ascii=False)

        key = "improved_extraction" if prompt_variant == "improved" else "vanilla_extraction"
        payload = fixture.get(key) or fixture.get("vanilla_extraction")
        return json.dumps(payload, ensure_ascii=False)

    def predict(
        self,
        image_path: Path,
        prompt: str,
        doc_id: str | None = None,
        prompt_variant: str = "vanilla",
        region_field: str | None = None,
        bypass_cache: bool = False,
    ) -> PatramResponse:
        t0 = time.perf_counter()
        region_tag = region_field or "full"
        cache_key = self._build_cache_key(image_path, prompt, region_tag=region_tag)
        cache_file = self.cache_dir / f"{cache_key}.json"

        expected_mode = "mock" if self.mock_mode else "real"
        if not bypass_cache and cache_file.exists():
            cached = json.loads(cache_file.read_text(encoding="utf-8"))
            if cached.get("mode") == expected_mode and cached.get("is_mock") == self.mock_mode:
                latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
                raw_out = cached["raw_output"]
                parsed = self._extract_json_block(raw_out)
                abstained = self.detect_abstention(raw_out, parsed)
                self._log_raw_call(
                    {
                        "doc_id": doc_id or image_path.stem,
                        "cache_key": cache_key,
                        "cache_hit": True,
                        "mode": expected_mode,
                        "is_mock": cached["is_mock"],
                        "region_field": region_field,
                        "prompt": prompt,
                        "raw_output": raw_out,
                        "latency_ms": latency_ms,
                    }
                )
                return PatramResponse(
                    raw_output=raw_out,
                    parsed_json=parsed,
                    abstained=abstained,
                    is_mock=cached["is_mock"],
                    cache_hit=True,
                    latency_ms=latency_ms,
                    cache_key=cache_key,
                )

        if self.mock_mode:
            raw_out = self._infer_mock(
                image_path=image_path,
                prompt=prompt,
                doc_id=doc_id,
                prompt_variant=prompt_variant,
                region_field=region_field,
            )
        else:
            raw_out = self._infer_real(image_path=image_path, prompt=prompt)

        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        cache_file.write_text(
            json.dumps(
                {
                    "raw_output": raw_out,
                    "mode": expected_mode,
                    "is_mock": self.mock_mode,
                    "model_id": self.model_id,
                }
            ),
            encoding="utf-8",
        )
        parsed = self._extract_json_block(raw_out)
        abstained = self.detect_abstention(raw_out, parsed)
        self._log_raw_call(
            {
                "doc_id": doc_id or image_path.stem,
                "cache_key": cache_key,
                "cache_hit": False,
                "is_mock": self.mock_mode,
                "region_field": region_field,
                "prompt": prompt,
                "raw_output": raw_out,
                "latency_ms": latency_ms,
            }
        )
        return PatramResponse(
            raw_output=raw_out,
            parsed_json=parsed,
            abstained=abstained,
            is_mock=self.mock_mode,
            cache_hit=False,
            latency_ms=latency_ms,
            cache_key=cache_key,
        )
