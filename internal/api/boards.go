package api

import (
	"encoding/json"
	"errors"
	"net/http"

	"pk95zentrale/internal/core"
	"pk95zentrale/internal/model"
	"pk95zentrale/internal/store"
)

// ---- dashboards ----

func (s *Server) listBoards(w http.ResponseWriter, r *http.Request) {
	list, err := s.C.Boards()
	if err != nil {
		internalErr(w, "dashboards", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"dashboards": list})
}

// saveBoard creates (POST) or changes (PUT /{id}) a dashboard.
func (s *Server) saveBoard(w http.ResponseWriter, r *http.Request) {
	var req struct {
		core.Board
		Template string `json:"template"` // tiles to start with, only for a new one
	}
	if !decode(w, r, &req) {
		return
	}
	b := req.Board
	b.ID = r.PathValue("id")
	if b.ID == "" && req.Template != "" {
		b.Tiles = core.TemplateTiles(req.Template)
	}
	saved, errs, err := s.C.SaveBoard(b)
	switch {
	case fieldErrs(w, errs):
	case errors.Is(err, core.ErrBoardChanged):
		writeErr(w, http.StatusConflict, err.Error())
	case errors.Is(err, store.ErrNotFound):
		fail(w, err)
	case err != nil:
		internalErr(w, "save dashboard", err)
	default:
		writeJSON(w, http.StatusOK, saved)
	}
}

func (s *Server) deleteBoard(w http.ResponseWriter, r *http.Request) {
	if err := s.C.DeleteBoard(r.PathValue("id")); err != nil {
		fail(w, err)
		return
	}
	ok(w)
}

func (s *Server) sendBoardData(w http.ResponseWriter, r *http.Request, b core.Board) {
	tiles, err := s.C.BoardData(r.Context(), b)
	if err != nil {
		internalErr(w, "dashboard data", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"tiles": tiles})
}

func (s *Server) boardData(w http.ResponseWriter, r *http.Request) {
	b, err := s.C.Board(r.PathValue("id"))
	if err != nil {
		fail(w, err)
		return
	}
	s.sendBoardData(w, r, b)
}

// previewTile answers the data of an unsaved tile: ?tile=<JSON>. It stores nothing.
func (s *Server) previewTile(w http.ResponseWriter, r *http.Request) {
	b, err := s.C.Board(r.PathValue("id"))
	if err != nil {
		fail(w, err)
		return
	}
	var t core.Tile
	if err := json.Unmarshal([]byte(r.URL.Query().Get("tile")), &t); err != nil {
		writeErr(w, http.StatusBadRequest, badJSON(err))
		return
	}
	d, errs, err := s.C.PreviewTile(r.Context(), b, t)
	if fieldErrs(w, errs) {
		return
	}
	if err != nil {
		internalErr(w, "tile preview", err)
		return
	}
	writeJSON(w, http.StatusOK, d)
}

// ---- thresholds ----

// getThresholds answers what the page Schwellwerte shows: the list for all customers, the
// built-in defaults and what became of them at every customer.
func (s *Server) getThresholds(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"thresholds": s.C.Settings().Thresholds, "defaults": model.DefaultThresholds(), "instances": s.C.Rows()})
}

func (s *Server) saveInstanceThresholds(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Thresholds []model.Threshold `json:"thresholds"`
		Off        bool              `json:"off"`
	}
	if !decode(w, r, &req) {
		return
	}
	id := r.PathValue("id")
	errs, err := s.C.SaveInstanceThresholds(id, req.Thresholds, req.Off)
	if fieldErrs(w, errs) {
		return
	}
	if err != nil {
		fail(w, err)
		return
	}
	in, err := s.C.Instance(id)
	if err != nil {
		fail(w, err)
		return
	}
	row, _ := s.C.Row(id)
	writeJSON(w, http.StatusOK, map[string]any{"thresholds": in.Thresholds, "off": in.NoThresholds, "row": row})
}
