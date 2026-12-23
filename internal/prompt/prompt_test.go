package prompt

import (
	"encoding/json"
	"testing"
)

func TestSchemaIsValidJSON(t *testing.T) {
	if !json.Valid([]byte(Schema)) {
		t.Fatal("invalid schema")
	}
}
