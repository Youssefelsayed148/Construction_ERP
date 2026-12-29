import React from 'react';
import { apiUrl } from '../../services/apiClient';
import { projectApi } from './projectApi';
import RecordSelect from './RecordSelect';

export const activityName = (code, name) => [code, name].filter(Boolean).join(' · ');

// One activity of the project's schedule, chosen by code and name.
export default function ActivitySelect({ projectId, ...field }) {
  return <RecordSelect {...field} labelOf={(row) => activityName(row.activity_code, row.name)}
    load={(offset) => projectApi(apiUrl(`/schedule/activities?project_id=${projectId}&limit=1000&offset=${offset}`))} />;
}
