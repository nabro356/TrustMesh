package main

import (
	"encoding/json"
	"fmt"
	"math"

	"github.com/hyperledger/fabric-contract-api-go/v2/contractapi"
)

type ModelGovernance struct{ contractapi.Contract }

// RegisterModel records an AI/ML model manifest (Champion or Shadow Challenger)
// and its artifact hash on-chain for Model Risk Management (MRM) auditability.
func (c *ModelGovernance) RegisterModel(ctx contractapi.TransactionContextInterface, raw string) (*ModelManifest, error) {
	var m ModelManifest
	if err := json.Unmarshal([]byte(raw), &m); err != nil {
		return nil, fmt.Errorf("invalid model manifest: %w", err)
	}
	if m.ModelID == "" || m.ArtifactHash == "" || m.Architecture == "" {
		return nil, fmt.Errorf("modelId, architecture, and artifactHash are required")
	}
	if m.Role == "" {
		m.Role = "CHALLENGER"
	}
	if m.Status == "" {
		m.Status = "SHADOW"
	}
	if math.IsNaN(m.PSIThreshold) || m.PSIThreshold <= 0 {
		m.PSIThreshold = 0.25
	}
	txTime, err := ctx.GetStub().GetTxTimestamp()
	if err != nil {
		return nil, err
	}
	actorOrg, err := ctx.GetClientIdentity().GetMSPID()
	if err != nil {
		return nil, err
	}
	m.ApprovedBy = actorOrg
	m.RegisteredAt = txTime.AsTime().UTC().Format("2006-01-02T15:04:05.999999999Z07:00")
	encoded, err := json.Marshal(m)
	if err != nil {
		return nil, err
	}
	if err := ctx.GetStub().PutState("model:"+m.ModelID, encoded); err != nil {
		return nil, fmt.Errorf("write model manifest: %w", err)
	}
	return &m, nil
}

// RecordDriftEvent writes a Population Stability Index (PSI) drift alert to the
// immutable ledger so participating banks and auditors can trace model drift.
func (c *ModelGovernance) RecordDriftEvent(ctx contractapi.TransactionContextInterface, raw string) (*DriftEvent, error) {
	var d DriftEvent
	if err := json.Unmarshal([]byte(raw), &d); err != nil {
		return nil, fmt.Errorf("invalid drift event: %w", err)
	}
	if d.EventID == "" || d.Feature == "" || math.IsNaN(d.PSI) || d.PSI < 0 {
		return nil, fmt.Errorf("eventId, feature, and non-negative psi are required")
	}
	if d.Status == "" {
		if d.PSI >= 0.25 {
			d.Status = "DRIFT_ALERT"
		} else if d.PSI >= 0.10 {
			d.Status = "MODERATE_SHIFT"
		} else {
			d.Status = "STABLE"
		}
	}
	txTime, err := ctx.GetStub().GetTxTimestamp()
	if err != nil {
		return nil, err
	}
	reporterOrg, err := ctx.GetClientIdentity().GetMSPID()
	if err != nil {
		return nil, err
	}
	d.ReporterOrg = reporterOrg
	d.RecordedAt = txTime.AsTime().UTC().Format("2006-01-02T15:04:05.999999999Z07:00")
	encoded, err := json.Marshal(d)
	if err != nil {
		return nil, err
	}
	if err := ctx.GetStub().PutState("drift:"+d.EventID, encoded); err != nil {
		return nil, fmt.Errorf("write drift event: %w", err)
	}
	return &d, nil
}

// PromoteChallenger promotes a registered shadow challenger model after review.
func (c *ModelGovernance) PromoteChallenger(ctx contractapi.TransactionContextInterface, modelID, notes string) (*ModelManifest, error) {
	if modelID == "" {
		return nil, fmt.Errorf("modelId is required")
	}
	raw, err := ctx.GetStub().GetState("model:" + modelID)
	if err != nil {
		return nil, err
	}
	if raw == nil {
		return nil, fmt.Errorf("model %s does not exist", modelID)
	}
	var m ModelManifest
	if err := json.Unmarshal(raw, &m); err != nil {
		return nil, err
	}
	txTime, err := ctx.GetStub().GetTxTimestamp()
	if err != nil {
		return nil, err
	}
	actorOrg, err := ctx.GetClientIdentity().GetMSPID()
	if err != nil {
		return nil, err
	}
	m.Role = "CHAMPION"
	m.Status = "ACTIVE"
	m.ApprovedBy = actorOrg
	m.RegisteredAt = txTime.AsTime().UTC().Format("2006-01-02T15:04:05.999999999Z07:00")
	if notes != "" {
		m.Notes = notes
	}
	encoded, err := json.Marshal(m)
	if err != nil {
		return nil, err
	}
	if err := ctx.GetStub().PutState("model:"+modelID, encoded); err != nil {
		return nil, err
	}
	return &m, nil
}

func (c *ModelGovernance) ReadModel(ctx contractapi.TransactionContextInterface, modelID string) (*ModelManifest, error) {
	raw, err := ctx.GetStub().GetState("model:" + modelID)
	if err != nil {
		return nil, err
	}
	if raw == nil {
		return nil, fmt.Errorf("model %s does not exist", modelID)
	}
	var m ModelManifest
	if err := json.Unmarshal(raw, &m); err != nil {
		return nil, err
	}
	return &m, nil
}

func (c *ModelGovernance) ReadDriftEvent(ctx contractapi.TransactionContextInterface, eventID string) (*DriftEvent, error) {
	raw, err := ctx.GetStub().GetState("drift:" + eventID)
	if err != nil {
		return nil, err
	}
	if raw == nil {
		return nil, fmt.Errorf("drift event %s does not exist", eventID)
	}
	var d DriftEvent
	if err := json.Unmarshal(raw, &d); err != nil {
		return nil, err
	}
	return &d, nil
}
