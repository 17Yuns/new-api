package ionet

import (
	"cmp"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/QuantumNous/new-api/common"

	"github.com/samber/lo"
)

// GetAvailableReplicas retrieves available replicas per location for specified hardware
func (c *Client) GetAvailableReplicas(hardwareID int, gpuCount int) (*AvailableReplicasResponse, error) {
	if hardwareID <= 0 {
		return nil, fmt.Errorf("hardware_id must be greater than 0")
	}
	if gpuCount < 1 {
		return nil, fmt.Errorf("gpu_count must be at least 1")
	}

	params := map[string]any{
		"hardware_id":  hardwareID,
		"hardware_qty": gpuCount,
	}

	endpoint := "/available-replicas" + buildQueryParams(params)

	resp, err := c.makeRequest("GET", endpoint, nil)
	if err != nil {
		return nil, fmt.Errorf("failed to get available replicas: %w", err)
	}

	type availableReplicaPayload struct {
		ID                int    `json:"id"`
		ISO2              string `json:"iso2"`
		Name              string `json:"name"`
		AvailableReplicas *int   `json:"available_replicas"`
	}
	var payload []availableReplicaPayload

	if err := decodeData(resp.Body, &payload); err != nil {
		return nil, fmt.Errorf("failed to parse available replicas response: %w", err)
	}

	if payload == nil {
		return nil, fmt.Errorf("missing IO.NET replica inventory")
	}
	for _, item := range payload {
		if item.ID <= 0 || item.AvailableReplicas == nil || *item.AvailableReplicas < 0 {
			return nil, fmt.Errorf("invalid IO.NET replica inventory")
		}
	}
	replicas := lo.Map(payload, func(item availableReplicaPayload, _ int) AvailableReplica {
		return AvailableReplica{
			LocationID:     item.ID,
			LocationName:   cmp.Or(strings.TrimSpace(item.Name), item.ISO2, fmt.Sprint(item.ID)),
			HardwareID:     hardwareID,
			HardwareName:   "",
			AvailableCount: *item.AvailableReplicas,
			MaxGPUs:        gpuCount,
		}
	})

	return &AvailableReplicasResponse{Replicas: replicas}, nil
}

// The current CaaS catalog is data[] at /hardware. Older installations
// expose data.hardware at /hardware/max-gpus-per-container.
func (c *Client) GetMaxGPUsPerContainer() (*MaxGPUResponse, error) {
	resp, err := c.makeRequest(http.MethodGet, "/hardware", nil)
	var apiErr *APIError
	if errors.As(err, &apiErr) && (apiErr.Code == http.StatusNotFound || apiErr.Code == http.StatusMethodNotAllowed || apiErr.Code == http.StatusGone) {
		resp, err = c.makeRequest(http.MethodGet, "/hardware/max-gpus-per-container", nil)
	}
	if err != nil {
		return nil, fmt.Errorf("failed to get hardware: %w", err)
	}
	var result MaxGPUResponse
	var payload struct {
		Data common.RawMessage `json:"data"`
	}
	if err := common.Unmarshal(resp.Body, &payload); err != nil {
		return nil, fmt.Errorf("failed to parse IO.NET hardware catalog: %w", err)
	}
	if common.GetJsonType(payload.Data) == "array" {
		err = common.Unmarshal(payload.Data, &result.Hardware)
	} else {
		err = common.Unmarshal(payload.Data, &result)
	}
	if err != nil || result.Hardware == nil {
		return nil, fmt.Errorf("invalid IO.NET hardware catalog")
	}
	total := 0
	for i := range result.Hardware {
		hw := &result.Hardware[i]
		if hw.HardwareID.value == nil || hw.Available == nil || *hw.Available < 0 {
			return nil, fmt.Errorf("invalid IO.NET hardware inventory")
		}
		hw.MinGPUsPerContainer = max(1, hw.MinGPUsPerContainer)
		if *hw.Available > 0 && hw.MaxGPUsPerContainer < hw.MinGPUsPerContainer {
			return nil, fmt.Errorf("invalid IO.NET GPU limits")
		}
		total += *hw.Available
	}
	if result.Total == 0 {
		result.Total = total
	}
	return &result, nil
}

func (c *Client) ListHardwareTypes() ([]HardwareType, int, error) {
	catalog, err := c.GetMaxGPUsPerContainer()
	if err != nil {
		return nil, 0, err
	}
	mapped := lo.Map(catalog.Hardware, func(hw MaxGPUInfo, _ int) HardwareType {
		return HardwareType{
			ID:             hw.HardwareID,
			Name:           cmp.Or(strings.TrimSpace(hw.HardwareName), "Hardware "+hw.HardwareID.String()),
			MinGPUs:        hw.MinGPUsPerContainer,
			MaxGPUs:        hw.MaxGPUsPerContainer,
			Available:      *hw.Available > 0,
			BrandName:      strings.TrimSpace(hw.BrandName),
			AvailableCount: *hw.Available,
			Location:       hw.Location,
			HourlyRate:     hw.Price,
		}
	})
	return mapped, catalog.Total, nil
}

// ListLocations retrieves available deployment locations (if supported by the API)
func (c *Client) ListLocations() (*LocationsResponse, error) {
	resp, err := c.makeRequest("GET", "/locations", nil)
	if err != nil {
		return nil, fmt.Errorf("failed to list locations: %w", err)
	}

	var locations LocationsResponse
	if err := decodeData(resp.Body, &locations); err != nil {
		return nil, fmt.Errorf("failed to parse locations response: %w", err)
	}

	locations.Locations = lo.Map(locations.Locations, func(location Location, _ int) Location {
		location.ISO2 = strings.ToUpper(strings.TrimSpace(location.ISO2))
		return location
	})

	if locations.Total == 0 {
		locations.Total = lo.SumBy(locations.Locations, func(location Location) int {
			return location.Available
		})
	}

	return &locations, nil
}

// GetHardwareType retrieves details about a specific hardware type
func (c *Client) GetHardwareType(hardwareID int) (*HardwareType, error) {
	if hardwareID <= 0 {
		return nil, fmt.Errorf("hardware ID must be greater than 0")
	}

	endpoint := fmt.Sprintf("/hardware/types/%d", hardwareID)

	resp, err := c.makeRequest("GET", endpoint, nil)
	if err != nil {
		return nil, fmt.Errorf("failed to get hardware type: %w", err)
	}

	// API response format not documented, assuming direct format
	var hardwareType HardwareType
	if err := common.Unmarshal(resp.Body, &hardwareType); err != nil {
		return nil, fmt.Errorf("failed to parse hardware type: %w", err)
	}

	return &hardwareType, nil
}

// GetLocation retrieves details about a specific location
func (c *Client) GetLocation(locationID int) (*Location, error) {
	if locationID <= 0 {
		return nil, fmt.Errorf("location ID must be greater than 0")
	}

	endpoint := fmt.Sprintf("/locations/%d", locationID)

	resp, err := c.makeRequest("GET", endpoint, nil)
	if err != nil {
		return nil, fmt.Errorf("failed to get location: %w", err)
	}

	// API response format not documented, assuming direct format
	var location Location
	if err := common.Unmarshal(resp.Body, &location); err != nil {
		return nil, fmt.Errorf("failed to parse location: %w", err)
	}

	return &location, nil
}

// GetLocationAvailability retrieves real-time availability for a specific location
func (c *Client) GetLocationAvailability(locationID int) (*LocationAvailability, error) {
	if locationID <= 0 {
		return nil, fmt.Errorf("location ID must be greater than 0")
	}

	endpoint := fmt.Sprintf("/locations/%d/availability", locationID)

	resp, err := c.makeRequest("GET", endpoint, nil)
	if err != nil {
		return nil, fmt.Errorf("failed to get location availability: %w", err)
	}

	// API response format not documented, assuming direct format
	var availability LocationAvailability
	if err := common.Unmarshal(resp.Body, &availability); err != nil {
		return nil, fmt.Errorf("failed to parse location availability: %w", err)
	}

	return &availability, nil
}
