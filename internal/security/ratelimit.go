package security

import (
	"sync"
	"time"
)

// SlidingWindowLimiter implements an in-memory per-IP sliding window rate limiter.
type SlidingWindowLimiter struct {
	mu          sync.Mutex
	limit       int
	window      time.Duration
	hits        map[string][]time.Time
	lastCleanup time.Time
}

func NewSlidingWindowLimiter(limit int, window time.Duration) *SlidingWindowLimiter {
	return &SlidingWindowLimiter{
		limit:       limit,
		window:      window,
		hits:        make(map[string][]time.Time),
		lastCleanup: time.Now(),
	}
}

// Allow reports whether key (e.g. client IP) is allowed to perform an action now.
func (l *SlidingWindowLimiter) Allow(key string) bool {
	now := time.Now()
	cutoff := now.Add(-l.window)

	l.mu.Lock()
	defer l.mu.Unlock()

	// Periodic cleanup to keep memory bounded
	if now.Sub(l.lastCleanup) > l.window*2 {
		for k, times := range l.hits {
			pruned := pruneOld(times, cutoff)
			if len(pruned) == 0 {
				delete(l.hits, k)
			} else {
				l.hits[k] = pruned
			}
		}
		l.lastCleanup = now
	}

	recent := pruneOld(l.hits[key], cutoff)
	if len(recent) >= l.limit {
		l.hits[key] = recent
		return false
	}
	l.hits[key] = append(recent, now)
	return true
}

func pruneOld(times []time.Time, cutoff time.Time) []time.Time {
	idx := 0
	for idx < len(times) && !times[idx].After(cutoff) {
		idx++
	}
	if idx == 0 {
		return times
	}
	if idx >= len(times) {
		return nil
	}
	return append([]time.Time(nil), times[idx:]...)
}
