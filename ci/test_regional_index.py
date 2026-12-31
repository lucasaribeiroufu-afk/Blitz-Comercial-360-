import importlib.util
import unittest
from pathlib import Path
import pyarrow as pa
import pyarrow.dataset as ds

spec=importlib.util.spec_from_file_location("regional_index",Path(__file__).with_name("regional-index.py"))
index=importlib.util.module_from_spec(spec)
spec.loader.exec_module(index)
BBOX={"xmin":-48.28,"xmax":-48.28,"ymin":-18.91,"ymax":-18.91}

class RegionalIndexTests(unittest.TestCase):
    def test_projection(self):
        valid={"id":"synthetic","names":{"primary":"Loja sintética"},"taxonomy":{"primary":"medical_supply"},
               "confidence":.9,"operating_status":"open","websites":["https://valid-example-domain.com"],"bbox":BBOX,
               "private_extra":"must not be projected"}
        missing={**valid,"id":"unknown","operating_status":None}
        closed={**valid,"id":"closed","operating_status":"permanently_closed"}
        unrelated={**valid,"id":"other","taxonomy":{"primary":"animal_physical_therapy"}}
        outside={**valid,"id":"outside","bbox":{"xmin":0.,"xmax":0.,"ymin":0.,"ymax":0.}}
        rows,truncated=index.project_places(ds.dataset(pa.Table.from_pylist([valid,missing,closed,unrelated,outside])))
        self.assertEqual([r["id"] for r in rows],["synthetic","unknown"])
        self.assertIsNone(rows[1]["operatingStatus"])
        stats=index.category_diagnostics(ds.dataset(pa.Table.from_pylist([valid,missing,closed,unrelated,outside])))
        self.assertEqual(stats["rows"],4)
        self.assertEqual(stats["selectedStatuses"],{"open":1,"missing":1,"permanently_closed":1})
        self.assertNotIn("private_extra",rows[0])
        self.assertFalse(truncated)
    def test_catalog_file_selection(self):
        def row(path): return {"collection":"place","type":"Feature","bbox":BBOX,
                  "assets":{"aws":{"alternate":{"s3":{"href":path}}}}}
        good="s3://"+index.PREFIX+"part-00000.parquet"
        self.assertEqual(index.selected_paths(pa.Table.from_pylist([row(good),row(good)])),[good[5:]])
        with self.assertRaises(ValueError): index.selected_paths(pa.Table.from_pylist([row("s3://other-bucket/file.parquet")]))
        with self.assertRaises(ValueError): index.selected_paths(pa.Table.from_pylist([row("s3://"+index.PREFIX+f"part-{n}.parquet") for n in range(index.MAX_FILES+1)]))

if __name__=="__main__": unittest.main()
