export function trainSelectionKey(row) {
  return row.observedAt ? `live:${row.name}` : `schedule:${row.date}:${row.id}`;
}

export function followAction(session,row) {
  const trip=session?.trip;
  const same=!!(row && trip && (trip.selectionKey
    ?trip.selectionKey===trainSelectionKey(row)
    :trip.name===row.name && trip.mode===(row.observedAt?'live':'schedule')));
  if(row && !same)return 'load';
  if(session?.active)return 'pause';
  if(trip)return 'resume';
  return row?'load':'none';
}
