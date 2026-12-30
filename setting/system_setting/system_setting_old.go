package system_setting

import "sync/atomic"

// WorkerRequiredEnabled blocks direct media and notification requests when no worker is configured.
var WorkerRequiredEnabled atomic.Bool

var ServerAddress = "http://localhost:3000"
var TaskPublicAddress = ""
var WorkerUrl = ""
var WorkerValidKey = ""
var WorkerAllowHttpImageRequestEnabled = false

func EnableWorker() bool {
	return WorkerUrl != ""
}
