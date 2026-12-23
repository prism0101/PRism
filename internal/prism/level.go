package prism

// Levels are the readers a model can write for. A level describes familiarity with this kind of
// change, not job title. It decides how things are explained, never which risks or findings are
// reported or what PRism recommends.
const (
	Beginner     = "beginner"
	Intermediate = "intermediate" // the default
	Expert       = "expert"
)

// Levels lists them from most to least explanation.
var Levels = []string{Beginner, Intermediate, Expert}
