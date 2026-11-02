/** Tetraedro de aresta 100 mm com faces para fora: 1.000.000 / 6 mm³ = 166,67 cm³. */
export const TETRA_STL = `solid tetra
facet normal 0 0 -1
outer loop
vertex 0 0 0
vertex 0 100 0
vertex 100 0 0
endloop
endfacet
facet normal -1 0 0
outer loop
vertex 0 0 0
vertex 0 0 100
vertex 0 100 0
endloop
endfacet
facet normal 0 -1 0
outer loop
vertex 0 0 0
vertex 100 0 0
vertex 0 0 100
endloop
endfacet
facet normal 1 1 1
outer loop
vertex 100 0 0
vertex 0 100 0
vertex 0 0 100
endloop
endfacet
endsolid tetra
`
export const GCODE_2H_50G = '; total estimated time: 2h 0m 0s\n; filament used [g] = 50\n'
export const tetraFile = (name = 'tetra.stl') => new File([TETRA_STL], name)
export const gcodeFile = (name = 'peca.gcode') => new File([GCODE_2H_50G], name)
