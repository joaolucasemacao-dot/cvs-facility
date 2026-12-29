# O rosto gerado (SoulX-FlashHead). Precisa de placa NVIDIA. Construa a partir da pasta motor/.
FROM pytorch/pytorch:2.7.1-cuda12.8-cudnn9-runtime
RUN apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/*
# o código dos autores, na revisão em que foi testado
RUN git init -q /flashhead && cd /flashhead && git remote add origin https://github.com/Soul-AILab/SoulX-FlashHead \
 && git fetch -q --depth 1 origin 8ca0f753181ec972eb6eff8455638f0878a74317 && git checkout -q FETCH_HEAD
RUN pip install --no-cache-dir "transformers==4.57.3" "diffusers>=0.34,<1" "accelerate>=1.8.1" einops easydict ftfy safetensors scikit-image librosa pyyaml \
      loguru pyloudnorm "opencv-python-headless>=4.12" "xfuser>=0.4.3" fastapi uvicorn websockets
COPY gemeo/__init__.py gemeo/gerador.py /app/gemeo/
COPY baixar.py modelos-rosto.json /app/
WORKDIR /app
RUN useradd -m clone && mkdir -p /modelos /home/clone/.cache && chown -R clone /modelos /home/clone/.cache
USER clone
ENV GEMEO_MODELOS=/modelos PYTHONUNBUFFERED=1
VOLUME ["/modelos"]
# na primeira vez baixa os modelos (cerca de 7 GB na Pro) e monta o programa da placa: alguns minutos
CMD ["sh", "-c", "test -n \"$DHS_TOKEN\" || { echo 'defina GEMEO_ROSTO_CHAVE'; exit 1; }; python baixar.py --rosto ${ROSTO_VERSAO:-pro} && exec python -m gemeo.gerador --modelos /modelos/rosto --codigo /flashhead --versao ${ROSTO_VERSAO:-pro} --porta 8795 --endereco 0.0.0.0"]
