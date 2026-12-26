<script setup>
// Aviso dos cursos com `beta` em data/courses.json: ninguém do curso conferiu os dados ainda.
import { curriculumService } from '../services/curriculumService'

defineProps({ courseCode: { type: String, required: true } })
</script>

<template>
  <v-alert v-if="curriculumService.getCourseInfo(courseCode).beta" type="warning" variant="tonal" icon="mdi-flask-outline" density="compact" class="rounded-lg text-body-medium">
    <strong>{{ curriculumService.getCourseName(courseCode) }} está em teste.</strong>
    A matriz e as turmas vêm das páginas da UFRGS, mas nenhum aluno do curso conferiu ainda, e a dificuldade das disciplinas é uma estimativa.
    Confira no Portal do Aluno antes da matrícula e
    <a href="https://github.com/RafaelSdeS/pam-ufrgs/issues" target="_blank" rel="noopener noreferrer">avise se achar um erro</a>.
  </v-alert>
</template>

<style scoped>
a { color: inherit; }
</style>
