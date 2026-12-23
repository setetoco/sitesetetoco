-- Prova da regra 3 (trocar o nome de um campo), com uma tabela temporária que some no fim.
-- Rodar só num banco descartável ou no de teste:
--   psql -X -v ON_ERROR_STOP=1 -f trocar-nome.sql <banco de teste>
\set ON_ERROR_STOP on
BEGIN;
CREATE TEMP TABLE troca (id bigint PRIMARY KEY, velho text, novo text);
INSERT INTO troca VALUES (1, 'antes', NULL), (2, NULL, NULL);

-- Ordem errada: preencher com a versão antiga da loja ainda no ar, que só grava em "velho".
UPDATE troca SET novo = velho WHERE novo IS NULL;
UPDATE troca SET velho = 'depois' WHERE id = 1;
-- Preencher de novo "só o que está vazio" não conserta: o valor errado não está vazio.
UPDATE troca SET novo = velho WHERE novo IS NULL;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM troca WHERE id = 1 AND velho = 'depois' AND novo = 'antes') THEN
    RAISE EXCEPTION 'esperava o valor velho deixado pela ordem errada';
  END IF;
  RAISE NOTICE 'OK: a ordem errada deixa valor velho para trás';
END $$;

-- Ordem certa: a versão antiga já saiu do ar, e toda gravação vai nos dois campos.
INSERT INTO troca VALUES (3, NULL, 'sobra'), (4, 'fonte', NULL);
UPDATE troca SET velho = 'os dois', novo = 'os dois' WHERE id = 2;
UPDATE troca SET novo = velho WHERE novo IS DISTINCT FROM velho;
DO $$
DECLARE mudou integer;
BEGIN
  IF EXISTS (SELECT 1 FROM troca WHERE novo IS DISTINCT FROM velho) THEN
    RAISE EXCEPTION 'esperava zero diferenças';
  END IF;
  -- Rodar de novo não muda nada.
  UPDATE troca SET novo = velho WHERE novo IS DISTINCT FROM velho;
  GET DIAGNOSTICS mudou = ROW_COUNT;
  IF mudou <> 0 THEN RAISE EXCEPTION 'esperava que repetir não mudasse nada'; END IF;
  RAISE NOTICE 'OK: a ordem certa zera as diferenças, e repetir não muda nada';
END $$;
ROLLBACK;
