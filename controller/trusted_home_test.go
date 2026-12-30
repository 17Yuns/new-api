package controller

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"net/http/httptest"
	"testing"
)

func TestTrustedHomeRevalidation(t *testing.T) {
	const pages = "https://pages.example"
	for _, bad := range []string{"https://pages.example.fake", "https://user@pages.example", "https://pages.example:8443", "http://pages.example", "data:text/html,test"} {
		assert.Empty(t, trustedHomeOrigin(pages, bad, "https://app.example"))
	}
	assert.Empty(t, trustedHomeOrigin(pages, pages, pages))
	old, site := common.OptionMap, system_setting.ServerAddress
	t.Cleanup(func() { common.OptionMap = old; system_setting.ServerAddress = site })
	system_setting.ServerAddress = "https://app.example"
	common.OptionMap = map[string]string{"HomePageContent": pages + "/welcome", "TrustedHomeOrigin": pages}
	etag := ""
	for _, trusted := range []bool{true, false} {
		if !trusted {
			delete(common.OptionMap, "TrustedHomeOrigin")
		}
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Request = httptest.NewRequest("GET", "/api/home_page_content", nil)
		c.Request.Header.Set("If-None-Match", etag)
		GetHomePageContent(c)
		require.Equal(t, 200, w.Code)
		var result publicContentResponse
		require.NoError(t, common.Unmarshal(w.Body.Bytes(), &result))
		require.Equal(t, pages+"/welcome", result.Data)
		if trusted {
			assert.Equal(t, pages, result.TrustedOrigin)
		} else {
			assert.Empty(t, result.TrustedOrigin)
		}
		etag = w.Header().Get("ETag")
		require.NotEmpty(t, etag)
	}
}
