/** Strong, well separated series colours shared by every chart, so none fade into the white card. */
export const SERIES_COLORS = ["#0050c8", "#b83c08", "#04703f", "#7b2cbf", "#b4232a", "#007c91"];

const axis = {
  axisLine: { lineStyle: { color: "#35445c" } },
  axisLabel: { color: "#35445c" },
  nameTextStyle: { color: "#35445c" },
  splitLine: { lineStyle: { color: "#d3dbe8" } },
};

export const CHART_THEME = {
  color: SERIES_COLORS,
  textStyle: { color: "#0b1526" },
  legend: { textStyle: { color: "#0b1526" } },
  line: { lineStyle: { width: 2.5 } },
  categoryAxis: axis,
  valueAxis: axis,
  timeAxis: axis,
};
