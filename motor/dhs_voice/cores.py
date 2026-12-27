import psutil


def busy_cores() -> int:
    """Um núcleo sobra para o navegador, que desenha o rosto. Sem isso, a menor disputa trava a conta inteira.

    Com dois fios por núcleo (Hyper-Threading), o sistema já tem onde encaixar o resto."""
    real, virtual = psutil.cpu_count(logical=False) or 4, psutil.cpu_count() or 4
    return max(2, min(8, real if virtual > real else real - 1))
