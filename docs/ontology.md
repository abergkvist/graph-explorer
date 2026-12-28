# Telling the model what the graph means

A schema tells an agent what the graph contains, not what it means. `get_schema` is introspected from
the data: labels, counts, property types and what each relationship connects. Two relationship types
that connect the same labels look identical to it, and a model that chooses by shape can pick the
wrong one. An ontology file supplies the meaning.

The file can be:

- a [Neo4j Ontology Graph Specification](https://neo4j.com/docs/ontology-graph-spec/) (OGS) document, in
  JSON or YAML
- a shorter brief generated from one
- a note you write yourself

**In the MCP server**, set `GRAPH_ONTOLOGY`. The server then offers the tool `get_ontology` beside
`get_schema`; without the variable, the tool is not there.

```json
"GRAPH_ONTOLOGY": "/path/to/ontology.json"
```

**In the studio**, set the path as **Ontology file** in the connection form. The assistant reads it before it
writes Cypher.

The file is passed on as it is. JSON is returned as structure and everything else, YAML included, as
text. Graph Explorer does not validate it against the specification. It is read again each time, so a change takes
effect without a restart. The limit is 256 KB: for a large ontology, use a brief that says what the
labels and relationship types mean.

[abergkvist/aro-ontology-graph](https://github.com/abergkvist/aro-ontology-graph) is a worked example,
with a generator that makes such a brief from an OGS document.
