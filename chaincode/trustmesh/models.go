package main

type RiskAttestation struct {
	TransactionID     string   `json:"transactionId"`
	SenderHash        string   `json:"senderHash"`
	ReceiverHash      string   `json:"receiverHash"`
	AmountPaise       int64    `json:"amountPaise"`
	Verdict           string   `json:"verdict"`
	TVP               float64  `json:"tvp"`
	Behavior          float64  `json:"behavior"`
	Graph             float64  `json:"graph"`
	Reason            string   `json:"reason"`
	IssuerOrg         string   `json:"issuerOrg"`
	CreatedAt         string   `json:"createdAt"`
	PolicyVersion     string   `json:"policyVersion,omitempty"`
	ChallengerVersion string   `json:"challengerVersion,omitempty"`
	SnapshotHash      string   `json:"snapshotHash,omitempty"`
	ReasonCodes       []string `json:"reasonCodes,omitempty"`
	ResolutionTier    string   `json:"resolutionTier,omitempty"`
}

type AuditRecord struct {
	ID            string          `json:"id"`
	TransactionID string          `json:"transactionId"`
	Verdict       string          `json:"verdict"`
	Attestation   RiskAttestation `json:"attestation"`
	ActorOrg      string          `json:"actorOrg"`
	CreatedAt     string          `json:"createdAt"`
}

type ModelManifest struct {
	ModelID      string  `json:"modelId"`
	Role         string  `json:"role"`
	Architecture string  `json:"architecture"`
	ArtifactHash string  `json:"artifactHash"`
	PSIThreshold float64 `json:"psiThreshold"`
	Status       string  `json:"status"`
	ApprovedBy   string  `json:"approvedBy"`
	RegisteredAt string  `json:"registeredAt"`
	Notes        string  `json:"notes,omitempty"`
}

type DriftEvent struct {
	EventID      string  `json:"eventId"`
	Feature      string  `json:"feature"`
	PSI          float64 `json:"psi"`
	Status       string  `json:"status"`
	ModelID      string  `json:"modelId"`
	WindowSize   int     `json:"windowSize"`
	Scenario     string  `json:"scenario,omitempty"`
	ReporterOrg  string  `json:"reporterOrg"`
	RecordedAt   string  `json:"recordedAt"`
}
