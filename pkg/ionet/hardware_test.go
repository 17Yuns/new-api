package ionet

import (
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCaaSHardwareInventory(t *testing.T) {
	for _, tc := range []struct {
		name      string
		status    int
		body      string
		wantCount int
		wantTotal int
		wantError bool
	}{
		{"current", 200, `{"data":[{"hardware_id":203,"hardware_name":"A100","max_gpus_per_container":4,"available":0,"location":null},{"hardware_id":"gpu_1x_a6000","hardware_name":"A6000","min_gpus_per_container":2,"max_gpus_per_container":2,"available":3,"location":"US"}]}`, 2, 3, false},
		{"legacy", 404, `{"data":{"hardware":[{"hardware_id":203,"max_gpus_per_container":4,"available":5}],"total":5}}`, 1, 5, false},
		{"empty", 200, `{"data":[]}`, 0, 0, false},
		{"missing", 200, `{"detail":"unknown response"}`, 0, 0, true},
		{"missing count", 200, `{"data":[{"hardware_id":203,"max_gpus_per_container":4}]}`, 0, 0, true},
		{"bad id", 200, `{"data":[{"hardware_id":false,"available":1}]}`, 0, 0, true},
		{"denied", 403, `{"detail":"denied"}`, 0, 0, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				assert.Equal(t, "GET", r.Method)
				if r.URL.Path == "/hardware" {
					w.WriteHeader(tc.status)
				} else {
					assert.Equal(t, "/hardware/max-gpus-per-container", r.URL.Path)
					assert.Equal(t, http.StatusNotFound, tc.status)
				}
				_, _ = io.WriteString(w, tc.body)
			}))
			defer server.Close()
			client := NewClientWithConfig("", server.URL, nil)
			list, total, err := client.ListHardwareTypes()
			if tc.wantError {
				require.Error(t, err)
				return
			}
			require.NoError(t, err)
			require.Len(t, list, tc.wantCount)
			assert.Equal(t, tc.wantTotal, total)
			if tc.name == "current" {
				assert.False(t, list[0].Available)
				assert.Equal(t, 2, list[1].MinGPUs)
				assert.True(t, list[1].Available)
				encoded, err := common.Marshal(list)
				require.NoError(t, err)
				assert.Contains(t, string(encoded), `"id":203`)
				assert.Contains(t, string(encoded), `"available_count":0`)
				assert.Contains(t, string(encoded), `"id":"gpu_1x_a6000"`)
				assert.Contains(t, string(encoded), `"location":"US"`)
			}
		})
	}
}

func TestCaaSRegionalDeployment(t *testing.T) {
	const request = `{"hardware_id":"gpu_1x_a6000","location_ids":["US"],"resource_private_name":"test","gpus_per_container":1,"duration_hours":2,"container_config":{"replica_count":1,"traffic_port":11434},"registry_config":{"image_url":"ollama/ollama:latest"}}`
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/price":
			assert.Equal(t, "gpu_1x_a6000", r.URL.Query().Get("hardware_id"))
			assert.Equal(t, `["US"]`, r.URL.Query().Get("location_ids"))
			_, _ = io.WriteString(w, `{"data":{"total_cost_usdc":4}}`)
		case "/deploy":
			assert.Equal(t, "POST", r.Method)
			body, err := io.ReadAll(r.Body)
			assert.NoError(t, err)
			assert.JSONEq(t, `{"billing_model":"duration",`+request[1:], string(body))
			_, _ = io.WriteString(w, `{"deployment_id":"test","status":"pending"}`)
		default:
			t.Errorf("unexpected endpoint %s", r.URL.Path)
			w.WriteHeader(404)
		}
	}))
	defer server.Close()
	client := NewClientWithConfig("", server.URL, nil)
	var input DeploymentRequest
	require.NoError(t, common.UnmarshalJsonStr(request, &input))
	price, err := client.GetPriceEstimation(&PriceEstimationRequest{
		HardwareID: input.HardwareID, LocationIDs: input.LocationIDs, GPUsPerContainer: 1, DurationHours: 2, ReplicaCount: 1,
	})
	require.NoError(t, err)
	assert.Equal(t, 4.0, price.EstimatedCost)
	result, err := client.DeployContainer(&input)
	require.NoError(t, err)
	assert.Equal(t, "test", result.DeploymentID)
	input.LocationIDs = append(input.LocationIDs, input.LocationIDs[0])
	_, err = client.DeployContainer(&input)
	require.Error(t, err)
}

func TestCaaSReplicaInventory(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, "/available-replicas", r.URL.Path)
		assert.Equal(t, "203", r.URL.Query().Get("hardware_id"))
		switch r.URL.Query().Get("hardware_qty") {
		case "1":
			_, _ = io.WriteString(w, `{"data":[{"id":2,"name":"US","available_replicas":2},{"id":3,"name":"CA","available_replicas":0}]}`)
		case "2":
			_, _ = io.WriteString(w, `{"data":[]}`)
		case "3":
			_, _ = io.WriteString(w, `{"data":[{"id":2,"name":"US"}]}`)
		default:
			_, _ = io.WriteString(w, `{"data":null}`)
		}
	}))
	defer server.Close()
	client := NewClientWithConfig("", server.URL, nil)
	list, err := client.GetAvailableReplicas(203, 1)
	require.NoError(t, err)
	require.Len(t, list.Replicas, 2)
	assert.Equal(t, 2, list.Replicas[0].AvailableCount)
	assert.Equal(t, 0, list.Replicas[1].AvailableCount)
	empty, err := client.GetAvailableReplicas(203, 2)
	require.NoError(t, err)
	assert.Empty(t, empty.Replicas)
	for _, count := range []int{3, 4} {
		_, err := client.GetAvailableReplicas(203, count)
		require.Error(t, err)
	}
}
