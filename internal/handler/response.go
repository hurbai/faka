package handler

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

type apiResponse struct {
	Success bool   `json:"success"`
	Data    any    `json:"data"`
	Error   string `json:"error"`
}

func ok(c *gin.Context, data any) {
	c.JSON(http.StatusOK, apiResponse{
		Success: true,
		Data:    data,
		Error:   "",
	})
}

func fail(c *gin.Context, status int, msg string) {
	c.JSON(status, apiResponse{
		Success: false,
		Data:    nil,
		Error:   msg,
	})
}
