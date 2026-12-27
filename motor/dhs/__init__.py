import os

# As contas do numpy aqui são pequenas. Com vários núcleos elas não ganham nada e atrasam a voz, que usa todos.
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
