"""Laço enxuto para o preditor de códigos do Qwen3-TTS.

A cada quadro de áudio (80 ms) o modelo oficial chama `generate()` do Transformers para prever
os 15 códigos restantes. A matemática é leve, mas a preparação de `generate()` se repete 12 vezes
por segundo de fala. Aqui usamos as mesmas camadas e os mesmos pesos, sem essa preparação.
`tests/test_engines.py` confere que o resultado sem sorteio é idêntico ao do pacote oficial.
"""
from __future__ import annotations

from types import SimpleNamespace

import torch
from transformers.cache_utils import DynamicCache


def _sample(logits: torch.Tensor, do_sample: bool, top_k: int, top_p: float, temperature: float) -> torch.Tensor:
    if not do_sample:
        return logits.argmax(-1, keepdim=True)
    logits = logits.float() / max(temperature, 1e-4)
    if top_k and top_k < logits.shape[-1]:
        logits, index = logits.topk(top_k, dim=-1)
    else:
        logits, index = logits.sort(dim=-1, descending=True)
    probs = logits.softmax(-1)
    if top_p < 1.0:
        keep = probs.cumsum(-1) - probs < top_p
        probs = probs * keep
        probs = probs / probs.sum(-1, keepdim=True)
    return index.gather(-1, torch.multinomial(probs, 1))


def install(talker) -> None:
    """Troca apenas `code_predictor.generate` desta instância pelo laço enxuto."""
    predictor = talker.code_predictor
    core = predictor.model
    embeddings = core.get_input_embeddings()
    steps = predictor.config.num_code_groups - 1

    def generate(
        inputs_embeds, max_new_tokens=steps, do_sample=True, top_p=1.0, top_k=50, temperature=0.9, **_unused
    ):
        cache = DynamicCache()
        position = 0
        codes = []
        embeds = inputs_embeds
        for step in range(max_new_tokens):
            hidden = predictor.small_to_mtp_projection(embeds)
            length = hidden.shape[1]
            positions = torch.arange(position, position + length, device=hidden.device)
            rotary = core.rotary_emb(hidden, positions.unsqueeze(0))
            mask = None
            if length > 1:
                mask = torch.ones(length, length, dtype=torch.bool, device=hidden.device).tril()[None, None]
            for layer in core.layers[: core.config.num_hidden_layers]:
                hidden = layer(
                    hidden,
                    attention_mask=mask,
                    position_ids=positions.unsqueeze(0),
                    past_key_values=cache,
                    use_cache=True,
                    cache_position=positions,
                    position_embeddings=rotary,
                )[0]
            logits = predictor.lm_head[step](core.norm(hidden[:, -1:]))[:, -1]
            token = _sample(logits, do_sample, top_k, top_p, temperature)
            codes.append(token)
            position += length
            if step + 1 < max_new_tokens:
                embeds = embeddings[step](token)
        return SimpleNamespace(sequences=torch.cat(codes, dim=-1))

    predictor.generate = generate
