# Serviço de voz da CVS Facility (Kokoro) — para hospedar no Hugging Face Spaces (grátis, CPU) ou qualquer servidor.
# Não é necessário para usar no computador: lá basta o iniciar-voz.bat.
FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY baixar_modelos.py texto_ptbr.py servidor_voz.py ./
ENV VOZ_MODELOS=/app/modelos VOZ_CACHE=/tmp/voz-cache VOZ_HOST=0.0.0.0 PORT=7860
# o modelo e as vozes já vão dentro da imagem: o serviço sobe pronto
RUN python baixar_modelos.py && chmod -R a+rX /app
EXPOSE 7860
CMD ["python", "servidor_voz.py"]
