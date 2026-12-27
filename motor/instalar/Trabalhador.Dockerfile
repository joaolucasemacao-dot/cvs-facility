# Trabalhador dos clones (rosto, voz, ouvido e cérebro local). Construa a partir da pasta motor/.
FROM python:3.13-slim-trixie AS cerebro
RUN apt-get update && apt-get install -y --no-install-recommends git cmake g++ make && rm -rf /var/lib/apt/lists/*
# Precisa do GCC 13 ou mais novo: com o 12, o cérebro fecha com "instrução ilegal" em processadores Intel com AMX.
RUN git init -q /llama && cd /llama && git remote add origin https://github.com/ggml-org/llama.cpp \
 && git fetch -q --depth 1 origin 3aac6b7107c80316abaf2920ec48f579485fca27 && git checkout -q FETCH_HEAD \
 && cmake -B obra -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=ON -DGGML_BACKEND_DL=ON -DGGML_CPU_ALL_VARIANTS=ON -DGGML_NATIVE=OFF -DLLAMA_CURL=OFF -DLLAMA_BUILD_TESTS=OFF \
 && cmake --build obra --target llama-server -j"$(nproc)"

FROM python:3.13-slim-trixie
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libgomp1 libgl1 libglib2.0-0 libegl1 libgles2 && rm -rf /var/lib/apt/lists/*
COPY requirements.txt /app/
RUN pip install --no-cache-dir -r /app/requirements.txt
COPY --from=cerebro /llama/obra/bin /opt/llama
COPY . /app
WORKDIR /app
RUN useradd -m clone && mkdir -p /modelos /dados && chown clone /modelos /dados
USER clone
ENV GEMEO_MODELOS=/modelos GEMEO_DADOS=/dados GEMEO_LLAMA=/opt/llama/llama-server LD_LIBRARY_PATH=/opt/llama PYTHONUNBUFFERED=1
VOLUME ["/modelos", "/dados"]
# na primeira vez baixa os modelos (cerca de 7 GB); depois só confere e abre
CMD ["sh", "-c", "python baixar.py $BAIXAR_OPCOES && exec python -m gemeo.trabalhador"]
